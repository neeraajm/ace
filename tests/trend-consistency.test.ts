// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  computeAttendanceSummary,
  computeCumulativeAttendanceTrend,
  resolveTrendSeriesState,
  type AttendanceMetricInput,
} from "../apps/web/src/features/attendance/metrics.ts";
import { getInstitutionalDateString } from "../apps/web/src/lib/time/institutional-time.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const WEB_SRC = path.join(REPO_ROOT, "apps/web/src");

function resolveTsTarget(candidate: string): string | null {
  for (const suffix of ["", ".ts", ".tsx", ".json", "/index.ts"]) {
    const full = candidate + suffix;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, ctx, nextResolve) {
    if (specifier.startsWith("@/")) {
      const hit = resolveTsTarget(path.join(WEB_SRC, specifier.slice(2)));
      if (hit) {
        return { url: pathToFileURL(hit).href, shortCircuit: true };
      }
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      ctx.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(new URL(ctx.parentURL).pathname);
      const hit = resolveTsTarget(path.resolve(parentDir, specifier));
      if (hit) {
        return { url: pathToFileURL(hit).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, ctx);
  },
  load(url, ctx, nextLoad) {
    if (url.endsWith(".json")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${fs.readFileSync(new URL(url), "utf8")};`,
      };
    }
    return nextLoad(url, ctx);
  },
});

const { AttendanceService, getAttendanceService } = await import(
  "../apps/web/src/server/attendance-service.ts"
);
const { buildInitialWorkspaceState } = await import(
  "../apps/web/src/server/fixtures/seed-data.ts"
);
const { JsonWorkspaceStore } = await import(
  "../apps/web/src/server/json-store.ts"
);

test("resolveTrendSeriesState handles constant 100%, single-point, empty, missing, and inconsistent payloads", () => {
  const threeDayRecords: AttendanceMetricInput[] = [];
  for (const day of ["2026-12-02", "2026-12-03", "2026-12-04"]) {
    for (let i = 0; i < 5; i++) {
      threeDayRecords.push({
        subjectId: `sub-${i}`,
        academicDate: day,
        status: "present",
      });
    }
  }
  const threeDaySummary = computeAttendanceSummary(threeDayRecords);
  const threeDayTrend = computeCumulativeAttendanceTrend(threeDayRecords);

  // Constant 100% across multiple days renders cleanly
  const steadyState = resolveTrendSeriesState({
    summary: threeDaySummary,
    trend: threeDayTrend,
    scopeLabel: "Overall",
  });
  assert.equal(steadyState.status, "ready");
  assert.equal(steadyState.series.length, 3);
  assert.deepEqual(
    steadyState.series.map((p) => p.percentage),
    [100, 100, 100],
  );
  assert.equal(steadyState.series[2].attendedEquivalent, 15);
  assert.equal(steadyState.series[2].eligibleConducted, 15);

  // Single-point trend renders cleanly rather than showing empty state
  const singleDayRecords: AttendanceMetricInput[] = [
    { subjectId: "sub-0", academicDate: "2026-12-02", status: "present" },
  ];
  const singleState = resolveTrendSeriesState({
    summary: computeAttendanceSummary(singleDayRecords),
    trend: computeCumulativeAttendanceTrend(singleDayRecords),
    scopeLabel: "MAJOR",
  });
  assert.equal(singleState.status, "ready");
  assert.equal(singleState.series.length, 1);
  assert.equal(singleState.series[0].percentage, 100);

  // Genuine empty state (0 confirmed hours AND empty trend)
  const genuineEmpty = resolveTrendSeriesState({
    summary: computeAttendanceSummary([]),
    trend: [],
    scopeLabel: "MDC",
  });
  assert.equal(genuineEmpty.status, "empty");
  assert.equal(
    genuineEmpty.message,
    "No confirmed attendance records yet for MDC.",
  );

  // Missing trend payload when confirmed hours > 0 must NOT show empty state
  const missingWithHours = resolveTrendSeriesState({
    summary: threeDaySummary,
    trend: undefined,
    scopeLabel: "Overall",
  });
  assert.equal(missingWithHours.status, "missing");
  assert.equal(missingWithHours.title, "Trend data unavailable");
  assert.equal(missingWithHours.message.includes("15 confirmed hours"), true);

  // Inconsistent payload: confirmed hours exist yet trend returned []
  const emptyArrayWithHours = resolveTrendSeriesState({
    summary: threeDaySummary,
    trend: [],
    scopeLabel: "Overall",
  });
  assert.equal(emptyArrayWithHours.status, "inconsistent");
  assert.equal(emptyArrayWithHours.title, "Trend data out of sync");

  // Inconsistent payload: terminal trend counts disagree with summary counts
  const mismatchedCounts = resolveTrendSeriesState({
    summary: threeDaySummary,
    trend: threeDayTrend.slice(0, 2), // stops at 10/10 instead of 15/15
    scopeLabel: "Overall",
  });
  assert.equal(mismatchedCounts.status, "inconsistent");
  assert.equal(mismatchedCounts.message.includes("10/10"), true);
  assert.equal(mismatchedCounts.message.includes("15/15"), true);
});

test("AttendanceService portal endpoint aligns overall/subject trends with summaries, excludes provisional sessions, and preserves state across service recreations", async () => {
  const prevSlot = globalThis.__attendanceJsonDevSlot;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "att-trend-test-"));
  const storePath = path.join(tmpDir, "workspace.json");

  try {
    // Seed temp workspace with 3 finalized days + 1 provisional collecting session
    const seeded = buildInitialWorkspaceState("2026-12-10");
    const stu1 = seeded.students.find(
      (s) => s.classId === seeded.classroom.id && s.rollNo === 1,
    );
    assert.ok(stu1, "Seeded student Roll #1 must exist");
    const stu1User = seeded.users.find((u) => u.studentId === stu1.id)!;
    const classTeacher = seeded.users.find(
      (u) => u.id === seeded.classroom.classTeacherUserId,
    )!;

    // Keep strictly the 3 oldest finalized days for Roll #1 (15 hours) and mark all present
    const distinctDates = Array.from(
      new Set(
        seeded.sessions
          .filter((s) => s.classId === seeded.classroom.id && Boolean(s.records[stu1.id]))
          .map((s) => s.academicDate),
      ),
    ).sort();
    const keepDates = new Set(distinctDates.slice(0, 3));
    seeded.sessions = seeded.sessions.filter(
      (s) => s.classId === seeded.classroom.id && keepDates.has(s.academicDate),
    );
    for (const sess of seeded.sessions) {
      if (sess.records[stu1.id]) {
        sess.records[stu1.id].status = "present";
      }
    }

    // Add an open unconfirmed provisional ("collecting") session on a fresh non-seeded date
    const { computeEditableUntilIso } = await import(
      "../apps/web/src/features/attendance/session-lifecycle.ts"
    );
    const provisionalDate = getInstitutionalDateString(
      new Date(),
      seeded.institution.timezone
    );
    const provisionalOpenedAt = new Date().toISOString();
    const provisionalEditableUntil = computeEditableUntilIso({
      academicDate: provisionalDate,
      openedAtIso: provisionalOpenedAt,
      timeZone: seeded.institution.timezone,
    });
    const provisionalSubjectId = stu1.enrolledSubjectIds[0];
    const provisionalSessionId = "sess-provisional-collecting-1";
    seeded.sessions.push({
      id: provisionalSessionId,
      classId: seeded.classroom.id,
      academicDate: provisionalDate,
      periodSeq: 1,
      subjectId: provisionalSubjectId,
      teacherUserId: classTeacher.id,
      status: "collecting",
      version: 1,
      openedAtIso: provisionalOpenedAt,
      verifiedAtIso: null,
      editableUntilIso: provisionalEditableUntil,
      teacherEdited: false,
      finalizedAtIso: null,
      appliedMutationIds: [],
      snapshot: [
        {
          studentId: stu1.id,
          rollNo: stu1.rollNo,
          displayName: stu1.displayName,
        },
      ],
      records: {
        [stu1.id]: {
          recordId: "rec-prov-1",
          status: "present",
          source: "manual_rollcall",
          reviewerUserId: classTeacher.id,
          revision: 1,
          updatedAtIso: "2026-12-10T04:00:00.000Z",
        },
      },
    });

    fs.writeFileSync(storePath, JSON.stringify(seeded, null, 2));

    // Verify getAttendanceService() returns fresh instances across invocations (HMR-safe)
    const legacyDummy = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });
    globalThis.__attendanceService = legacyDummy;
    globalThis.__attendanceServiceVersion = "ace-workspace-v1";

    const s1 = getAttendanceService();
    const s2 = getAttendanceService();
    assert.notEqual(s1, s2, "getAttendanceService must not pin a sticky singleton");
    assert.equal(globalThis.__attendanceService, undefined);

    // Instance 1 operating on shared JSON store path (simulates pre-HMR instance)
    const svcBeforeHmr = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });
    const publicStu = {
      id: stu1User.id,
      institutionId: stu1User.institutionId,
      loginIdentifier: stu1User.loginIdentifier,
      displayName: stu1User.displayName,
      role: stu1User.role,
      classId: stu1User.classId,
      studentId: stu1User.studentId,
      isClassTeacher: false,
    };

    const portal1 = (await svcBeforeHmr.getStudentPortalData(publicStu)) as {
      ok: true;
      data: {
        overall: ReturnType<typeof computeAttendanceSummary>;
        trendOverall: ReturnType<typeof computeCumulativeAttendanceTrend>;
        bySubject: Array<{
          subjectId: string;
          summary: ReturnType<typeof computeAttendanceSummary>;
          trend: ReturnType<typeof computeCumulativeAttendanceTrend>;
        }>;
      };
    };

    assert.equal(portal1.ok, true);
    assert.equal(portal1.data.overall.eligibleConducted, 15);
    assert.equal(portal1.data.overall.percentage, 100);
    assert.equal(Array.isArray(portal1.data.trendOverall), true);
    assert.equal(portal1.data.trendOverall.length, 3);
    assert.equal(
      portal1.data.trendOverall[2].eligibleConducted,
      portal1.data.overall.eligibleConducted,
    );
    assert.equal(
      portal1.data.trendOverall[2].attendedEquivalent,
      portal1.data.overall.attendedEquivalent,
    );
    assert.equal(portal1.data.trendOverall[2].percentage, 100);

    // Every subject trend's final point agrees strictly with its summary (provisional collecting excluded!)
    for (const sub of portal1.data.bySubject) {
      assert.equal(Array.isArray(sub.trend), true);
      if (sub.summary.eligibleConducted === 0) {
        assert.equal(sub.trend.length, 0);
      } else {
        const tail = sub.trend[sub.trend.length - 1];
        assert.equal(tail.eligibleConducted, sub.summary.eligibleConducted);
        assert.equal(tail.attendedEquivalent, sub.summary.attendedEquivalent);
        assert.equal(tail.percentage, sub.summary.percentage);
      }
    }

    // Confirm provisional session via instance 1 -> recreate a fresh instance (simulating HMR reload)
    const publicTeacher = {
      id: classTeacher.id,
      institutionId: classTeacher.institutionId,
      loginIdentifier: classTeacher.loginIdentifier,
      displayName: classTeacher.displayName,
      role: classTeacher.role,
      classId: classTeacher.classId,
      studentId: null,
      isClassTeacher: true,
    };
    const syncRes = await svcBeforeHmr.syncSessionBatch(publicTeacher, {
      sessionId: provisionalSessionId,
      batchId: "batch-test-1",
      confirm: true,
      mutations: [
        {
          mutationId: "mut-1",
          studentId: stu1.id,
          status: "absent",
        },
      ],
    });
    assert.equal(syncRes.ok, true);

    const svcAfterHmr = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });
    const portal2 = (await svcAfterHmr.getStudentPortalData(publicStu)) as typeof portal1;
    assert.equal(portal2.ok, true);
    assert.equal(portal2.data.overall.eligibleConducted, 16);
    assert.equal(portal2.data.overall.attendedEquivalent, 15);
    assert.equal(portal2.data.trendOverall.length, 4);
    assert.equal(portal2.data.trendOverall[3].academicDate, provisionalDate);
    assert.equal(portal2.data.trendOverall[3].attendedEquivalent, 15);
    assert.equal(portal2.data.trendOverall[3].eligibleConducted, 16);
    assert.equal(
      portal2.data.trendOverall[3].percentage,
      portal2.data.overall.percentage,
    );

    const updatedSub = portal2.data.bySubject.find(
      (s) => s.subjectId === provisionalSubjectId,
    )!;
    const subTail = updatedSub.trend[updatedSub.trend.length - 1];
    assert.equal(subTail.attendedEquivalent, updatedSub.summary.attendedEquivalent);
    assert.equal(subTail.eligibleConducted, updatedSub.summary.eligibleConducted);
    assert.equal(subTail.percentage, updatedSub.summary.percentage);
  } finally {
    globalThis.__attendanceJsonDevSlot = prevSlot;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("AttendanceService builds single-point trend cleanly for a student with one confirmed day", async () => {
  const prevSlot = globalThis.__attendanceJsonDevSlot;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "att-single-pt-"));
  const storePath = path.join(tmpDir, "workspace.json");

  try {
    const seeded = buildInitialWorkspaceState();
    const stu = seeded.students.find(
      (s) => s.classId === seeded.classroom.id && s.rollNo === 1,
    )!;
    const usr = seeded.users.find((u) => u.studentId === stu.id)!;
    // Retain only a single confirmed finalized session for this test
    const finalizedOne = seeded.sessions.find(
      (s) => s.status === "finalized" && s.records[stu.id],
    )!;
    finalizedOne.records[stu.id].status = "present";
    seeded.sessions = [finalizedOne];
    fs.writeFileSync(storePath, JSON.stringify(seeded, null, 2));

    const svc = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });
    const res = (await svc.getStudentPortalData({
      id: usr.id,
      institutionId: usr.institutionId,
      loginIdentifier: usr.loginIdentifier,
      displayName: usr.displayName,
      role: usr.role,
      classId: usr.classId,
      studentId: usr.studentId,
      isClassTeacher: false,
    })) as {
      ok: true;
      data: {
        overall: ReturnType<typeof computeAttendanceSummary>;
        trendOverall: ReturnType<typeof computeCumulativeAttendanceTrend>;
      };
    };

    assert.equal(res.ok, true);
    assert.equal(res.data.overall.eligibleConducted, 1);
    assert.equal(res.data.trendOverall.length, 1);
    assert.equal(res.data.trendOverall[0].percentage, 100);
    assert.equal(res.data.trendOverall[0].eligibleConducted, 1);
  } finally {
    globalThis.__attendanceJsonDevSlot = prevSlot;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
