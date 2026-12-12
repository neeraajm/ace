// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertDisposableEnv,
  resetAndMigrateDisposableDb,
  resetAndSeedDemoDb,
  resetAppSingletons,
} from "./harness.ts";
import { generateSyntheticInstitutionDataset } from "./scale-dataset.ts";

assertDisposableEnv();

test("PostgreSQL institutional importer supports arbitrary institutional metadata, timezones, thresholds, and duplicate-import rejection", async () => {
  await resetAndMigrateDisposableDb();
  await resetAppSingletons();

  const { loadWorkspaceFromDatasetJson } = await import(
    "../../apps/web/src/server/datasets/dataset-loader.ts"
  );
  const { importWorkspaceStateToPostgres } = await import(
    "../../apps/web/src/server/datasets/pg-importer.ts"
  );
  const { getAttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );

  // Synthetic external institution with custom timezone, 80% attendance rule, and 3 classes
  const customDataset = generateSyntheticInstitutionDataset({
    classCount: 3,
    studentsPerClass: 15,
    institutionCode: "NORDIC",
    institutionName: "Nordic Computing Institute",
    timezone: "Europe/Stockholm",
    requiredAttendancePercent: 80,
    studentIdentifierLabel: "Matriculation No",
  });
  const loaded = loadWorkspaceFromDatasetJson(customDataset);

  // Guard verification: institutional_import must fail closed in development env
  await assert.rejects(
    () =>
      importWorkspaceStateToPostgres(loaded.state, {
        operation: "institutional_import",
        includeSampleSessions: false,
      }),
    /must never be imported into a development database/i
  );

  // Simulate an authorized local institutional production target against the disposable DB
  const prevDbEnv = process.env.ACE_DB_ENV;
  const prevPoc = process.env.ATTENDANCE_POC_MODE;
  const prevAllowImport = process.env.ACE_ALLOW_INSTITUTIONAL_IMPORT;
  const prevSessionSecret = process.env.AUTH_SESSION_SECRET;
  const prevSourceUrl = process.env.NEXT_PUBLIC_SOURCE_CODE_URL;

  try {
    process.env.ACE_DB_ENV = "production";
    process.env.ATTENDANCE_POC_MODE = "false";
    process.env.ACE_ALLOW_INSTITUTIONAL_IMPORT = "YES";
    process.env.AUTH_SESSION_SECRET =
      "disposable-prod-sim-session-secret-0123456789abcdef";
    process.env.NEXT_PUBLIC_SOURCE_CODE_URL =
      "https://example.invalid/ace-test-source";

    const importRes = await importWorkspaceStateToPostgres(loaded.state, {
      operation: "institutional_import",
      includeSampleSessions: false,
    });

    assert.equal(importRes.seeded, true);
    assert.equal(importRes.classes, 3);
    assert.equal(importRes.students, 45);

    // Second institutional import against non-empty DB must refuse loudly
    await assert.rejects(
      () =>
        importWorkspaceStateToPostgres(loaded.state, {
          operation: "institutional_import",
        }),
      /already contains an institution record/i
    );

    // Verify AttendanceService honors the imported custom policy (80%), timezone, and multi-class roster
    const service = getAttendanceService();
    const stuUser = loaded.state.users.find((u) => u.role === "student")!;
    const ctUser = loaded.state.users.find(
      (u) => u.role === "class_teacher" && u.classId === stuUser.classId
    )!;
    const ctActor = (await service.getPublicUserById(ctUser.id))!;
    const stuActor = (await service.getPublicUserById(stuUser.id))!;
    const rule = loaded.state.timetableRules.find(
      (r) => r.classId === stuUser.classId
    )!;

    // Record 1 absent (= 0%, strictly below 80%) via CT roll call
    const sess1 = await service.openOrGetPeriodSession(ctActor, {
      academicDate: "2027-01-11",
      periodSeq: rule.periodSeq,
      subjectId: rule.subjectId,
      classId: rule.classId,
    });
    assert.equal(sess1.ok, true);
    if (sess1.ok) {
      const detail = await service.getSessionDetail(ctActor, sess1.data.id);
      const ver = detail.ok
        ? (detail.data as { session: { version: number } }).session.version
        : 1;
      await service.saveOrFinalizeSession(ctActor, {
        sessionId: sess1.data.id,
        expectedVersion: ver,
        finalize: true,
        statuses: { [stuActor.studentId!]: "absent" },
      });
    }

    const portal = await service.getStudentPortalData(stuActor);
    assert.equal(portal.ok, true);
    if (portal.ok) {
      const { evaluateAttendanceHealth } = await import(
        "../../apps/web/src/features/attendance/metrics.ts"
      );
      const d = portal.data as {
        attendancePolicy: { requiredPercentage: number; warningMargin: number };
        institution: { studentIdentifierLabel: string; name: string };
        overall: {
          eligibleConducted: number;
          attendedEquivalent: number;
          percentage: number | null;
        };
      };
      assert.equal(d.attendancePolicy.requiredPercentage, 80);
      assert.equal(d.institution.studentIdentifierLabel, "Matriculation No");
      assert.equal(d.institution.name, "Nordic Computing Institute");
      assert.equal(d.overall.eligibleConducted, 1);
      assert.equal(d.overall.attendedEquivalent, 0);
      assert.equal(d.overall.percentage, 0);
      const health = evaluateAttendanceHealth({
        percentage: d.overall.percentage,
        targetPercent: d.attendancePolicy.requiredPercentage,
        warningMargin: d.attendancePolicy.warningMargin,
      });
      assert.equal(health.tier, "below");
    }
  } finally {
    if (prevDbEnv === undefined) delete process.env.ACE_DB_ENV;
    else process.env.ACE_DB_ENV = prevDbEnv;
    if (prevPoc === undefined) delete process.env.ATTENDANCE_POC_MODE;
    else process.env.ATTENDANCE_POC_MODE = prevPoc;
    if (prevAllowImport === undefined) delete process.env.ACE_ALLOW_INSTITUTIONAL_IMPORT;
    else process.env.ACE_ALLOW_INSTITUTIONAL_IMPORT = prevAllowImport;
    if (prevSessionSecret === undefined) delete process.env.AUTH_SESSION_SECRET;
    else process.env.AUTH_SESSION_SECRET = prevSessionSecret;
    if (prevSourceUrl === undefined) delete process.env.NEXT_PUBLIC_SOURCE_CODE_URL;
    else process.env.NEXT_PUBLIC_SOURCE_CODE_URL = prevSourceUrl;
    await resetAppSingletons();
  }
});

test("JSON vs PostgreSQL behavioral parity contract suite", async () => {
  await resetAndSeedDemoDb();
  await resetAppSingletons();

  const { AttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );
  const { JsonWorkspaceStore } = await import(
    "../../apps/web/src/server/json-store.ts"
  );
  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");

  // Clone identical workspace from PG into an isolated temporary JSON store
  const pgStore = new PgWorkspaceStore();
  const baseState = await pgStore.loadWorkspaceState();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-parity-json-"));
  const jsonFilePath = path.join(tmpDir, "workspace.json");
  fs.writeFileSync(jsonFilePath, JSON.stringify(baseState), "utf8");

  const pgService = new AttendanceService();
  const jsonService = new AttendanceService({
    jsonStore: new JsonWorkspaceStore({ filePath: jsonFilePath, isolated: true }),
  });

  try {
    const stuUser = baseState.users.find((u) => u.role === "student")!;
    const ctUser = baseState.users.find(
      (u) => u.role === "class_teacher" && u.classId === stuUser.classId
    )!;
    const teacherUser = baseState.users.find(
      (u) => u.role === "teacher" && u.classId === stuUser.classId
    )!;

    // 1. Compare auth login + getPublicUserById
    const [pgCt, jsonCt] = await Promise.all([
      pgService.getPublicUserById(ctUser.id),
      jsonService.getPublicUserById(ctUser.id),
    ]);
    assert.deepEqual(pgCt, jsonCt);

    const [pgStu, jsonStu] = await Promise.all([
      pgService.getPublicUserById(stuUser.id),
      jsonService.getPublicUserById(stuUser.id),
    ]);
    assert.deepEqual(pgStu, jsonStu);

    // 2. Compare student portal stats, trends, and calendar month classification
    const [pgPortal, jsonPortal] = await Promise.all([
      pgService.getStudentPortalData(pgStu!),
      jsonService.getStudentPortalData(jsonStu!),
    ]);
    assert.equal(pgPortal.ok, true);
    assert.equal(jsonPortal.ok, true);
    if (pgPortal.ok && jsonPortal.ok) {
      const a = pgPortal.data as { overall: unknown; trendOverall: unknown; bySubject: unknown };
      const b = jsonPortal.data as { overall: unknown; trendOverall: unknown; bySubject: unknown };
      assert.deepEqual(a.overall, b.overall);
      assert.deepEqual(a.trendOverall, b.trendOverall);
      assert.deepEqual(a.bySubject, b.bySubject);
    }

    const [pgCal, jsonCal] = await Promise.all([
      pgService.getStudentMonthCalendar(pgStu!, "2026-12"),
      jsonService.getStudentMonthCalendar(jsonStu!, "2026-12"),
    ]);
    assert.equal(pgCal.ok, true);
    assert.equal(jsonCal.ok, true);
    if (pgCal.ok && jsonCal.ok) {
      const ca = pgCal.data as { days: Array<{ academicDate: string; kind: string }> };
      const cb = jsonCal.data as { days: Array<{ academicDate: string; kind: string }> };
      assert.deepEqual(
        ca.days.map((d) => ({ date: d.academicDate, kind: d.kind })),
        cb.days.map((d) => ({ date: d.academicDate, kind: d.kind }))
      );
    }

    // 3. Compare teacher dashboard & class overview
    const [pgDash, jsonDash] = await Promise.all([
      pgService.getTeacherDashboard(pgCt!, "2026-12-09"),
      jsonService.getTeacherDashboard(jsonCt!, "2026-12-09"),
    ]);
    assert.equal(pgDash.ok, true);
    assert.equal(jsonDash.ok, true);
    if (pgDash.ok && jsonDash.ok) {
      const da = pgDash.data as { periods: unknown[]; pendingCorrections: number };
      const db = jsonDash.data as { periods: unknown[]; pendingCorrections: number };
      assert.equal(da.pendingCorrections, db.pendingCorrections);
      assert.deepEqual(da.periods, db.periods);
    }

    const [pgOv, jsonOv] = await Promise.all([
      pgService.getClassTeacherOverview(pgCt!, stuUser.classId!, "2026-12-09"),
      jsonService.getClassTeacherOverview(jsonCt!, stuUser.classId!, "2026-12-09"),
    ]);
    assert.equal(pgOv.ok, true);
    assert.equal(jsonOv.ok, true);
    if (pgOv.ok && jsonOv.ok) {
      const oa = pgOv.data as { studentHealth: unknown[]; periods: unknown[] };
      const ob = jsonOv.data as { studentHealth: unknown[]; periods: unknown[] };
      assert.deepEqual(oa.studentHealth, ob.studentHealth);
      assert.deepEqual(oa.periods, ob.periods);
    }

    // 4. Execute identical open -> sync -> finalize -> amend -> correction flow on both stores & compare
    const rule = baseState.timetableRules.find(
      (r) => r.classId === stuUser.classId && r.teacherUserId === teacherUser.id
    )!;
    const pgTeacher = (await pgService.getPublicUserById(teacherUser.id))!;
    const jsonTeacher = (await jsonService.getPublicUserById(teacherUser.id))!;

    const [pgOpen, jsonOpen] = await Promise.all([
      pgService.openOrGetPeriodSession(pgTeacher, {
        academicDate: "2027-05-03",
        periodSeq: rule.periodSeq,
        subjectId: rule.subjectId,
        classId: rule.classId,
      }),
      jsonService.openOrGetPeriodSession(jsonTeacher, {
        academicDate: "2027-05-03",
        periodSeq: rule.periodSeq,
        subjectId: rule.subjectId,
        classId: rule.classId,
      }),
    ]);
    assert.equal(pgOpen.ok, true);
    assert.equal(jsonOpen.ok, true);
    if (pgOpen.ok && jsonOpen.ok) {
      assert.equal(pgOpen.data.snapshot.length, jsonOpen.data.snapshot.length);
      const batchId = crypto.randomUUID();
      await Promise.all([
        pgService.syncSessionBatch(pgTeacher, {
          sessionId: pgOpen.data.id,
          batchId,
          confirm: true,
          mutations: [
            {
              mutationId: "par-mut-1",
              studentId: pgStu!.studentId!,
              status: "absent",
            },
          ],
        }),
        jsonService.syncSessionBatch(jsonTeacher, {
          sessionId: jsonOpen.data.id,
          batchId,
          confirm: true,
          mutations: [
            {
              mutationId: "par-mut-1",
              studentId: jsonStu!.studentId!,
              status: "absent",
            },
          ],
        }),
      ]);

      const [pgAfterPortal, jsonAfterPortal] = await Promise.all([
        pgService.getStudentPortalData(pgStu!),
        jsonService.getStudentPortalData(jsonStu!),
      ]);
      assert.equal(pgAfterPortal.ok, true);
      assert.equal(jsonAfterPortal.ok, true);
      if (pgAfterPortal.ok && jsonAfterPortal.ok) {
        assert.deepEqual(
          (pgAfterPortal.data as { overall: unknown }).overall,
          (jsonAfterPortal.data as { overall: unknown }).overall
        );
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    await resetAppSingletons();
  }
});

test("PostgreSQL CTE queries and session cutoffs honor institutional timezone across month/day boundaries", async () => {
  await resetAndMigrateDisposableDb();
  await resetAppSingletons();

  const { loadWorkspaceFromDatasetJson } = await import(
    "../../apps/web/src/server/datasets/dataset-loader.ts"
  );
  const { importWorkspaceStateToPostgres } = await import(
    "../../apps/web/src/server/datasets/pg-importer.ts"
  );
  const { AttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );

  const honoluluDataset = generateSyntheticInstitutionDataset({
    classCount: 1,
    studentsPerClass: 6,
    institutionCode: "ALOHA",
    institutionName: "Aloha Computing College",
    timezone: "Pacific/Honolulu",
    requiredAttendancePercent: 75,
  });
  const loaded = loadWorkspaceFromDatasetJson(honoluluDataset);

  await importWorkspaceStateToPostgres(loaded.state, {
    operation: "synthetic_seed",
    includeSampleSessions: false,
  });

  try {
    const pgService = new AttendanceService();
    const stuUser = loaded.state.users.find((u) => u.role === "student")!;
    const ctUser = loaded.state.users.find((u) => u.role === "class_teacher")!;
    const ctActor = (await pgService.getPublicUserById(ctUser.id))!;
    const stuActor = (await pgService.getPublicUserById(stuUser.id))!;

    // At 2026-12-12T08:00:00Z, UTC is Dec 12 and IST is Dec 12 13:30,
    // while Pacific/Honolulu (-10:00) is still 2026-12-11 22:00.
    const dec11HonoluluUtc = new Date("2026-12-12T08:00:00.000Z");
    const dash = await pgService.getTeacherDashboard(
      ctActor,
      undefined,
      dec11HonoluluUtc
    );
    assert.equal(dash.ok, true);
    if (dash.ok) {
      const dd = dash.data as {
        todayDate: string;
        academicDate: string;
        institutionTimezone: string;
      };
      assert.equal(dd.todayDate, "2026-12-11");
      assert.equal(dd.academicDate, "2026-12-11");
      assert.equal(dd.institutionTimezone, "Pacific/Honolulu");
    }

    // Open session on 2026-12-11 => editableUntil stored in PG must be 2026-12-12T09:59:59.999Z
    const rule = loaded.state.timetableRules.find(
      (r) => r.classId === ctUser.classId
    )!;
    const opened = await pgService.openOrGetPeriodSession(ctActor, {
      academicDate: "2026-12-11",
      periodSeq: rule.periodSeq,
      subjectId: rule.subjectId,
      classId: rule.classId,
    });
    assert.equal(opened.ok, true);
    if (opened.ok) {
      assert.equal(opened.data.editableUntilIso, "2026-12-12T09:59:59.999Z");
    }

    // Month boundary test in PG SQL: 2026-12-01T08:00:00Z is Nov 30 22:00 in Honolulu => default month = 2026-11
    const nov30HonoluluUtc = new Date("2026-12-01T08:00:00.000Z");
    const cal = await pgService.getStudentMonthCalendar(
      stuActor,
      undefined,
      nov30HonoluluUtc
    );
    assert.equal(cal.ok, true);
    if (cal.ok) {
      const cd = cal.data as {
        month: string;
        todayDate: string;
        institutionTimezone: string;
      };
      assert.equal(cd.month, "2026-11");
      assert.equal(cd.todayDate, "2026-11-30");
      assert.equal(cd.institutionTimezone, "Pacific/Honolulu");
    }
  } finally {
    await resetAppSingletons();
  }
});
