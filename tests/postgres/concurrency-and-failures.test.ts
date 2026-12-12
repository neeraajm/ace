// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import test from "node:test";
import postgres from "../../apps/web/node_modules/postgres/src/index.js";
import {
  assertDisposableEnv,
  resetAndMigrateDisposableDb,
  resetAndSeedDemoDb,
  resetAppSingletons,
  resetDisposableSchema,
} from "./harness.ts";

assertDisposableEnv();

test("PostgreSQL concurrency suite: session race, sync idempotency, finalize, amendments, corrections, roll uniqueness, and multi-instance persistence", async () => {
  const { unpooledUrl } = assertDisposableEnv();
  await resetAndSeedDemoDb();
  await resetAppSingletons();

  const { getAttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );
  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");

  const store = new PgWorkspaceStore();
  const state = await store.loadWorkspaceState();
  const service = getAttendanceService();

  const csClass = state.classrooms![0];
  const ctUser = state.users.find(
    (u) => u.role === "class_teacher" && u.classId === csClass.id
  )!;
  const studentUser = state.users.find(
    (u) => u.role === "student" && u.classId === csClass.id
  )!;
  const ctActor = (await service.getPublicUserById(ctUser.id))!;
  const stuActor = (await service.getPublicUserById(studentUser.id))!;
  const csRule = state.timetableRules.find((r) => r.classId === csClass.id)!;

  // 1. Concurrent openOrGetPeriodSession race -> exactly 1 DB session created, all converge cleanly
  const openRaces = await Promise.all(
    Array.from({ length: 8 }, () =>
      service.openOrGetPeriodSession(ctActor, {
        academicDate: "2027-03-01",
        periodSeq: csRule.periodSeq,
        subjectId: csRule.subjectId,
        classId: csClass.id,
      })
    )
  );
  for (const r of openRaces) {
    assert.equal(r.ok, true, !r.ok ? r.error : "");
  }
  const uniqueIds = new Set(
    openRaces.map((r) => (r.ok ? r.data.id : "fail"))
  );
  assert.equal(uniqueIds.size, 1, "All concurrent opens must resolve to the single winning session");
  const raceSessionId = openRaces[0].ok ? openRaces[0].data.id : "";
  const snapStudents = openRaces[0].ok ? openRaces[0].data.snapshot : [];

  // 2. Concurrent sync batch idempotency race: identical batchId replays cleanly without double revision bumps
  const sharedBatchId = crypto.randomUUID();
  const mutStu = snapStudents[0].studentId;
  const mutReplays = await Promise.all(
    Array.from({ length: 5 }, () =>
      service.syncSessionBatch(ctActor, {
        sessionId: raceSessionId,
        batchId: sharedBatchId,
        mutations: [
          {
            mutationId: "race-mut-1",
            studentId: mutStu,
            status: "absent",
          },
        ],
      })
    )
  );
  for (const r of mutReplays) {
    assert.equal(r.ok, true);
  }

  // Verify revision only incremented once across 5 identical batch requests
  const afterSyncDetail = await service.getSessionDetail(ctActor, raceSessionId);
  assert.equal(afterSyncDetail.ok, true);
  let currentVer = 1;
  if (afterSyncDetail.ok) {
    const p = afterSyncDetail.data as {
      session: {
        version: number;
        records: Record<string, { revision: number; status: string }>;
      };
    };
    assert.equal(p.session.records[mutStu].status, "absent");
    assert.equal(p.session.records[mutStu].revision, 2);
    currentVer = p.session.version;
  }

  // 3. Concurrent finalize race with stale/same expectedVersion -> exactly 1 winner, losers get 409
  const finRaces = await Promise.all(
    Array.from({ length: 4 }, () =>
      service.saveOrFinalizeSession(ctActor, {
        sessionId: raceSessionId,
        expectedVersion: currentVer,
        finalize: true,
        statuses: {},
      })
    )
  );
  const finOk = finRaces.filter((r) => r.ok);
  const finConflict = finRaces.filter((r) => !r.ok && r.status === 409);
  assert.equal(finOk.length, 1, "Exactly one finalize racer must win");
  assert.equal(finConflict.length, 3, "Remaining racers must cleanly receive 409 conflict");

  // 4. Concurrent amendment race on same record -> optimistic revision + version guard rejects stale racers with 409
  const amendRaces = await Promise.all([
    service.amendSessionRecord(ctActor, {
      sessionId: raceSessionId,
      studentId: mutStu,
      newStatus: "excused",
      reason: "Concurrent amend A",
    }),
    service.amendSessionRecord(ctActor, {
      sessionId: raceSessionId,
      studentId: mutStu,
      newStatus: "late",
      reason: "Concurrent amend B",
    }),
    service.amendSessionRecord(ctActor, {
      sessionId: raceSessionId,
      studentId: mutStu,
      newStatus: "present",
      reason: "Concurrent amend C",
    }),
  ]);
  const amendWinners = amendRaces.filter((r) => r.ok);
  const amendConflicts = amendRaces.filter((r) => !r.ok && r.status === 409);
  assert.equal(amendWinners.length, 1, "Exactly 1 concurrent amendment may succeed");
  assert.equal(amendConflicts.length, 2, "Stale concurrent amendments must get 409");

  // 5. Concurrent duplicate pending correction request race -> DB partial unique index enforces single pending row
  const finalizedHistorical = state.sessions.find(
    (s) => s.classId === csClass.id && s.status === "finalized"
  )!;
  const corrSubRaces = await Promise.all(
    Array.from({ length: 5 }, (_, idx) =>
      service.submitCorrectionRequest(stuActor, {
        sessionId: finalizedHistorical.id,
        reason: `Concurrent submission attempt ${idx}`,
      })
    )
  );
  const corrSubOk = corrSubRaces.filter((r) => r.ok);
  const corrSubConflict = corrSubRaces.filter((r) => !r.ok && r.status === 409);
  assert.equal(corrSubOk.length, 1, "Exactly 1 pending correction may exist");
  assert.equal(corrSubConflict.length, 4, "Duplicate pending submissions must get 409");

  // 6. Simultaneous correction resolution race -> 1 wins (approved/rejected), remaining get 409
  const corrId = corrSubOk[0].ok ? corrSubOk[0].data.id : "";
  const corrResRaces = await Promise.all([
    service.resolveCorrection(ctActor, {
      correctionId: corrId,
      decision: "approved",
      newStatus: "excused",
      resolutionNote: "Approve race winner",
    }),
    service.resolveCorrection(ctActor, {
      correctionId: corrId,
      decision: "rejected",
      resolutionNote: "Reject race loser",
    }),
    service.resolveCorrection(ctActor, {
      correctionId: corrId,
      decision: "approved",
      newStatus: "late",
      resolutionNote: "Approve race 2",
    }),
  ]);
  assert.equal(corrResRaces.filter((r) => r.ok).length, 1);
  assert.equal(corrResRaces.filter((r) => !r.ok && r.status === 409).length, 2);

  // 7. Concurrent student creation / roll conflict race -> 1 succeeds, others get 409 (zero 500s)
  const raceRoll = 980;
  const addRaces = await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      service.addOrImportStudents(ctActor, csClass.id, [
        {
          rollNo: raceRoll,
          studentCode: `DEM-RACE-980-${i}`,
          displayName: `Race Student ${i}`,
          loginIdentifier: `dem-race-980-${i}`,
        },
      ])
    )
  );
  assert.equal(addRaces.filter((r) => r.ok).length, 1);
  assert.equal(addRaces.filter((r) => !r.ok && r.status === 409).length, 3);

  // 8. Multi-instance restart persistence (reset singletons -> fresh AttendanceService reads same committed data)
  await resetAppSingletons();
  const freshService = getAttendanceService();
  const reloadedSession = await freshService.getSessionDetail(ctActor, raceSessionId);
  assert.equal(reloadedSession.ok, true);
  if (reloadedSession.ok) {
    const d = reloadedSession.data as {
      session: { status: string; revisions?: unknown[] };
      revisions: unknown[];
    };
    assert.equal(d.session.status, "finalized");
    assert.equal(d.revisions.length, 1);
  }

  // Verify DB table integrity counts match winning operations
  const sql = postgres(unpooledUrl, { max: 1 });
  try {
    const revRows = await sql<{ c: number }[]>`
      SELECT count(*)::int AS c FROM attendance_revisions ar
      INNER JOIN attendance_records rec ON rec.id = ar.record_id
      WHERE rec.period_id = ${raceSessionId}::uuid
    `;
    assert.equal(revRows[0].c, 1);
  } finally {
    await sql.end({ timeout: 5 });
    await resetAppSingletons();
  }
});

test("Multi-process advisory lock migration concurrency test (3 parallel runners)", async () => {
  const env = assertDisposableEnv();
  await resetDisposableSchema();
  const { verifyMigrationArtifacts } = await import(
    "../../apps/web/src/db/migrations.ts"
  );
  const expectedMigrations = verifyMigrationArtifacts().count;

  const repoRoot = path.resolve(import.meta.dirname, "../..");
  const runnerScript = `
    import { runGuardedMigrations } from "./apps/web/src/db/migrate.ts";
    import { closeDb } from "./apps/web/src/db/index.ts";
    const res = await runGuardedMigrations();
    await closeDb();
    console.log("MIG_RESULT=" + JSON.stringify(res));
  `;

  const cleanChildEnv = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    ACE_RUN_PG_INTEGRATION: "true",
    ACE_STORAGE_MODE: "postgres",
    ACE_DB_ENV: "development",
    ATTENDANCE_POC_MODE: "true",
    DATABASE_URL: env.databaseUrl,
    DATABASE_URL_UNPOOLED: env.unpooledUrl,
  };

  const runChild = () =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(
        "node",
        ["--import", "./tests/postgres/ts-loader.ts", "--input-type=module", "-e", runnerScript],
        { cwd: repoRoot, env: cleanChildEnv }
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d.toString()));
      child.stderr.on("data", (d) => (stderr += d.toString()));
      child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    });

  const children = await Promise.all([runChild(), runChild(), runChild()]);
  let totalNewlyApplied = 0;
  for (const c of children) {
    assert.equal(c.code, 0, `Migration child failed: ${c.stderr}`);
    const match = c.stdout.match(/MIG_RESULT=(\{.*\})/);
    assert.ok(match, `Missing MIG_RESULT in child output: ${c.stdout}`);
    const parsed = JSON.parse(match[1]) as { newlyAppliedCount: number; appliedAfterCount: number };
    assert.equal(parsed.appliedAfterCount, expectedMigrations);
    totalNewlyApplied += parsed.newlyAppliedCount;
  }
  assert.equal(
    totalNewlyApplied,
    expectedMigrations,
    "Across 3 concurrent migration processes, advisory lock ensures migrations run strictly once total"
  );
});

test("Transaction atomicity & unreachable DB failure containment", async () => {
  const env = assertDisposableEnv();
  await resetAndMigrateDisposableDb();
  const { seedDatabase } = await import("../../apps/web/src/db/seed.ts");
  await seedDatabase();
  await resetAppSingletons();

  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");
  const { evaluateDatabaseReadiness } = await import(
    "../../apps/web/src/db/readiness.ts"
  );
  const store = new PgWorkspaceStore();
  const state = await store.loadWorkspaceState();

  // Trigger mid-transaction FK/constraint failure inside persistOpenedSession audit insert or invalid reviewer FK
  const bogusPeriodId = crypto.randomUUID();
  const invalidSession = {
    id: bogusPeriodId,
    classId: state.classrooms![0].id,
    academicDate: "2027-04-01",
    periodSeq: 1,
    subjectId: state.subjects[0].id,
    teacherUserId: state.users.find((u) => u.role === "class_teacher")!.id,
    status: "collecting" as const,
    version: 1,
    openedAtIso: new Date().toISOString(),
    finalizedAtIso: null,
    snapshot: [
      {
        studentId: state.students[0].id,
        rollNo: state.students[0].rollNo,
        displayName: state.students[0].displayName,
      },
    ],
    records: {
      [state.students[0].id]: {
        recordId: crypto.randomUUID(),
        status: "present" as const,
        source: "manual_rollcall" as const,
        // Non-existent reviewer FK triggers PG 23503 right AFTER period_instances & attendance_sessions inserts!
        reviewerUserId: "00000000-0000-4000-8000-00000000dead",
        revision: 1,
        updatedAtIso: new Date().toISOString(),
      },
    },
  };

  await assert.rejects(() =>
    store.persistOpenedSession(
      invalidSession,
      {
        id: crypto.randomUUID(),
        actorUserId: invalidSession.teacherUserId,
        actorName: "Test",
        actorRole: "class_teacher",
        operation: "session.open",
        targetType: "session",
        targetId: bogusPeriodId,
        summary: "Should roll back",
        createdAtIso: new Date().toISOString(),
      },
      state.institution.id
    )
  );

  // Verify TX rolled back completely: zero orphaned period_instances or attendance_sessions
  const sql = postgres(env.unpooledUrl, { max: 1 });
  try {
    const orphans = await sql<{ p: number; s: number }[]>`
      SELECT
        (SELECT count(*)::int FROM period_instances WHERE id = ${bogusPeriodId}::uuid) AS p,
        (SELECT count(*)::int FROM attendance_sessions WHERE id = ${bogusPeriodId}::uuid) AS s
    `;
    assert.equal(orphans[0].p, 0, "Rolled-back transaction must leave zero period_instances");
    assert.equal(orphans[0].s, 0, "Rolled-back transaction must leave zero attendance_sessions");
  } finally {
    await sql.end({ timeout: 5 });
  }

  // Unreachable PostgreSQL check fails safely with 503 DATABASE_UNAVAILABLE without leaking credentials
  const downReady = await evaluateDatabaseReadiness({
    env: {
      ACE_STORAGE_MODE: "postgres",
      ACE_DB_ENV: "development",
      DATABASE_URL: "postgresql://secretuser:secretpass@127.0.0.1:59999/ace_pg_down",
      DATABASE_URL_UNPOOLED:
        "postgresql://secretuser:secretpass@127.0.0.1:59999/ace_pg_down",
    },
    timeoutMs: 800,
  });
  assert.equal(downReady.httpStatus, 503);
  assert.equal(downReady.code, "DATABASE_UNAVAILABLE");
  assert.equal(JSON.stringify(downReady).includes("secretpass"), false);
  await resetAppSingletons();
});
