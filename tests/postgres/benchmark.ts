// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import postgres from "../../apps/web/node_modules/postgres/src/index.js";
import {
  assertDisposableEnv,
  assertDisposableServer,
  percentile,
  resetAndMigrateDisposableDb,
  resetAndSeedDemoDb,
  resetAppSingletons,
  setPostgresContainerSqlLogging,
  withContainerSqlCount,
} from "./harness.ts";
import { generateSyntheticInstitutionDataset } from "./scale-dataset.ts";

const CONTAINER_NAME = process.env.ACE_PG_TEST_CONTAINER ?? "ace-pg-integ-18";

interface OpMetric {
  operation: string;
  iterations: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  sqlCount: number;
}

async function timeIterations(
  iterations: number,
  warmups: number,
  fn: (idx: number) => Promise<void>
): Promise<{ p50Ms: number; p95Ms: number; maxMs: number; iterations: number }> {
  for (let w = 0; w < warmups; w++) {
    await fn(-(w + 1));
  }
  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    await fn(i);
    samples.push(performance.now() - t0);
  }
  return {
    iterations,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
    maxMs: percentile(samples, 100),
  };
}

async function seedSyntheticHistoricalSessions(
  databaseUrl: string,
  state: import("../../apps/web/src/server/types.ts").AttendanceWorkspaceState,
  sessionsPerClass: number
): Promise<{ sessionsInserted: number; recordsInserted: number }> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const classes = state.classrooms ?? [state.classroom];
    const weekdays = [
      "2026-10-05",
      "2026-10-06",
      "2026-10-07",
      "2026-10-08",
      "2026-10-09",
      "2026-10-12",
      "2026-10-13",
      "2026-10-14",
      "2026-10-15",
      "2026-10-16",
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
      "2026-10-23",
    ];

    const periodRows: Array<Record<string, unknown>> = [];
    const sessionRows: Array<Record<string, unknown>> = [];
    const snapshotRows: Array<Record<string, unknown>> = [];
    const recordRows: Array<Record<string, unknown>> = [];

    for (const cls of classes) {
      const classStudents = state.students.filter(
        (s) => s.classId === cls.id && s.enrollmentStatus === "active"
      );
      const classRules = state.timetableRules.filter((r) => r.classId === cls.id);
      if (classStudents.length === 0 || classRules.length === 0) continue;

      for (let sIdx = 0; sIdx < sessionsPerClass; sIdx++) {
        const academicDate = weekdays[sIdx % weekdays.length];
        const periodSeq = (sIdx % 3) + 1;
        const rule =
          classRules.find((r) => r.periodSeq === periodSeq) ?? classRules[0];
        const periodId = crypto.randomUUID();
        const sessionId = crypto.randomUUID();
        const batchId = crypto.randomUUID();
        const startTs = `${academicDate}T04:00:00.000Z`;
        const endTs = `${academicDate}T05:00:00.000Z`;

        periodRows.push({
          id: periodId,
          class_id: cls.id,
          academic_date: academicDate,
          period_seq: periodSeq,
          subject_id: rule.subjectId,
          assigned_teacher_user_id: rule.teacherUserId,
          starts_at_utc: startTs,
          ends_at_utc: endTs,
          origin: "rule",
          state: "finalized",
        });

        sessionRows.push({
          id: sessionId,
          period_id: periodId,
          initiator_user_id: rule.teacherUserId,
          status: "finalized",
          version: 1,
          teacher_edited: true,
          opened_at: startTs,
          verified_at: endTs,
          finalized_at: endTs,
          applied_mutation_ids_json: [batchId],
        });

        for (const stu of classStudents) {
          snapshotRows.push({
            id: crypto.randomUUID(),
            session_id: sessionId,
            student_id: stu.id,
            roll_no: stu.rollNo,
            display_name: stu.displayName,
          });
          recordRows.push({
            id: crypto.randomUUID(),
            period_id: periodId,
            student_id: stu.id,
            academic_status: stu.rollNo % 10 === 0 ? "absent" : "present",
            source: "manual_rollcall",
            reviewer_user_id: rule.teacherUserId,
            revision: 1,
          });
        }
      }
    }

    const chunkSize = 500;
    for (let i = 0; i < periodRows.length; i += chunkSize) {
      await sql`
        INSERT INTO period_instances ${sql(
          periodRows.slice(i, i + chunkSize),
          "id",
          "class_id",
          "academic_date",
          "period_seq",
          "subject_id",
          "assigned_teacher_user_id",
          "starts_at_utc",
          "ends_at_utc",
          "origin",
          "state"
        )}
        ON CONFLICT DO NOTHING
      `;
    }
    for (let i = 0; i < sessionRows.length; i += chunkSize) {
      await sql`
        INSERT INTO attendance_sessions ${sql(
          sessionRows.slice(i, i + chunkSize),
          "id",
          "period_id",
          "initiator_user_id",
          "status",
          "version",
          "teacher_edited",
          "opened_at",
          "verified_at",
          "finalized_at",
          "applied_mutation_ids_json"
        )}
        ON CONFLICT DO NOTHING
      `;
    }
    for (let i = 0; i < snapshotRows.length; i += chunkSize) {
      await sql`
        INSERT INTO roster_snapshot_entries ${sql(
          snapshotRows.slice(i, i + chunkSize),
          "id",
          "session_id",
          "student_id",
          "roll_no",
          "display_name"
        )}
        ON CONFLICT DO NOTHING
      `;
    }
    for (let i = 0; i < recordRows.length; i += chunkSize) {
      await sql`
        INSERT INTO attendance_records ${sql(
          recordRows.slice(i, i + chunkSize),
          "id",
          "period_id",
          "student_id",
          "academic_status",
          "source",
          "reviewer_user_id",
          "revision"
        )}
        ON CONFLICT DO NOTHING
      `;
    }
    await sql`ANALYZE`;
    return {
      sessionsInserted: sessionRows.length,
      recordsInserted: recordRows.length,
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function runExplainProbes(
  databaseUrl: string,
  sampleStudentId: string,
  sampleUserId: string,
  sampleClassId: string,
  sampleTeacherId: string,
  sampleInstitutionId: string,
  sampleRecordId: string
): Promise<Array<{ name: string; executionTimeMs: number; planLines: string[] }>> {
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  const explainQueries: Array<{ name: string; run: () => Promise<string[]> }> = [
    {
      name: "attendance_records_by_student",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, period_id, academic_status, revision, updated_at
            FROM attendance_records
            WHERE student_id = ${sampleStudentId}
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "roster_snapshot_entries_by_student",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT session_id, roll_no
            FROM roster_snapshot_entries
            WHERE student_id = ${sampleStudentId}
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "class_enrollments_by_student",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT class_id, roll_no, effective_to
            FROM class_enrollments
            WHERE student_id = ${sampleStudentId}
              AND effective_to IS NULL
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "role_assignments_by_user",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT role, class_id
            FROM role_assignments
            WHERE user_id = ${sampleUserId}
              AND valid_to IS NULL
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "period_instances_by_class_date",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, academic_date, period_seq, state
            FROM period_instances
            WHERE class_id = ${sampleClassId}
              AND academic_date >= '2026-10-01'
              AND academic_date <= '2026-10-31'
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "period_instances_by_teacher_date",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, class_id, period_seq
            FROM period_instances
            WHERE assigned_teacher_user_id = ${sampleTeacherId}
              AND academic_date = '2026-10-05'
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "correction_requests_by_student",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, status, created_at
            FROM correction_requests
            WHERE student_id = ${sampleStudentId}
            ORDER BY created_at DESC
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "attendance_revisions_by_record",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, version, created_at
            FROM attendance_revisions
            WHERE record_id = ${sampleRecordId}
            ORDER BY version DESC
          `
        ).map((r) => r["QUERY PLAN"]),
    },
    {
      name: "audit_events_by_institution_created_at",
      run: async () =>
        (
          await sql<{ "QUERY PLAN": string }[]>`
            EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
            SELECT id, operation, created_at
            FROM audit_events
            WHERE institution_id = ${sampleInstitutionId}
            ORDER BY created_at DESC
            LIMIT 50
          `
        ).map((r) => r["QUERY PLAN"]),
    },
  ];

  const results: Array<{ name: string; executionTimeMs: number; planLines: string[] }> = [];
  try {
    for (const q of explainQueries) {
      const planLines = await q.run();
      const execLine = planLines.find((l) => l.includes("Execution Time:"));
      const match = execLine?.match(/Execution Time:\s*([\d.]+)\s*ms/);
      results.push({
        name: q.name,
        executionTimeMs: match ? Number(match[1]) : -1,
        planLines,
      });
    }
    return results;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main() {
  const args = new Map<string, string>();
  for (const arg of process.argv.slice(2)) {
    const [k, v] = arg.split("=");
    if (k && v !== undefined) args.set(k.replace(/^--/, ""), v);
  }
  const label = args.get("label") ?? "run";
  const outPath = args.get("out");
  const skipScale = args.get("skip-scale") === "true";

  const envInfo = assertDisposableEnv();
  await assertDisposableServer(envInfo.databaseUrl);

  const { evaluateDatabaseReadiness } = await import("../../apps/web/src/db/readiness.ts");
  const { getAttendanceService } = await import("../../apps/web/src/server/attendance-service.ts");
  const { importWorkspaceStateToPostgres } = await import(
    "../../apps/web/src/server/datasets/pg-importer.ts"
  );
  const { loadWorkspaceFromDatasetJson } = await import(
    "../../apps/web/src/server/datasets/dataset-loader.ts"
  );
  const { default: demoCollegeJson } = await import(
    "../../apps/web/src/server/fixtures/demo-college.json"
  );
  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");

  const report: Record<string, unknown> = {
    label,
    timestamp: new Date().toISOString(),
    databaseName: envInfo.databaseName,
    demoTier: {},
    scaleTiers: {},
    concurrencyTiers: [],
    explainPlansAt2000: [],
  };

  // --- TIER 1: ACE Demo College (42 students) ---
  setPostgresContainerSqlLogging(CONTAINER_NAME, false);
  await resetAndMigrateDisposableDb();
  setPostgresContainerSqlLogging(CONTAINER_NAME, true);
  const migMeasure = await withContainerSqlCount(CONTAINER_NAME, () =>
    resetAndMigrateDisposableDb()
  );
  const { seedDatabase } = await import("../../apps/web/src/db/seed.ts");
  const seedMeasure = await withContainerSqlCount(CONTAINER_NAME, () => seedDatabase());
  const seedIdempMeasure = await withContainerSqlCount(CONTAINER_NAME, () => seedDatabase());

  // Also measure pg-importer cleanly on 42 students
  setPostgresContainerSqlLogging(CONTAINER_NAME, false);
  await resetAndMigrateDisposableDb();
  const demoLoaded = loadWorkspaceFromDatasetJson(demoCollegeJson, {
    demoDefaultPassword: process.env.ACE_DEMO_DEFAULT_PASSWORD || "AceDemo#2026",
  });
  setPostgresContainerSqlLogging(CONTAINER_NAME, true);
  const import42Measure = await withContainerSqlCount(CONTAINER_NAME, () =>
    importWorkspaceStateToPostgres(demoLoaded.state, {
      operation: "synthetic_seed",
      includeSampleSessions: true,
    })
  );

  // Re-seed full 42-student workspace with 39 historical sessions for operational timing
  await resetAndSeedDemoDb();
  await resetAppSingletons();
  setPostgresContainerSqlLogging(CONTAINER_NAME, false);

  const store = new PgWorkspaceStore();
  const state = await store.loadWorkspaceState();
  const service = getAttendanceService();

  const studentUser = state.users.find((u) => u.role === "student")!;
  const ctUser = state.users.find((u) => u.role === "class_teacher")!;
  const teacherUser = state.users.find((u) => u.role === "teacher")!;

  const authStudent = (await service.getPublicUserById(studentUser.id))!;
  const authCt = (await service.getPublicUserById(ctUser.id))!;
  const authTeacher = (await service.getPublicUserById(teacherUser.id))!;
  const teacherRule = state.timetableRules.find(
    (r) => r.teacherUserId === authTeacher.id
  )!;

  const measureOp = async (
    name: string,
    iterations: number,
    warmups: number,
    fn: (idx: number) => Promise<void>
  ): Promise<OpMetric> => {
    setPostgresContainerSqlLogging(CONTAINER_NAME, true);
    const counted = await withContainerSqlCount(CONTAINER_NAME, () => fn(-999));
    setPostgresContainerSqlLogging(CONTAINER_NAME, false);

    const timings = await timeIterations(iterations, warmups, fn);
    return {
      operation: name,
      ...timings,
      sqlCount: counted.sqlCount,
    };
  };

  const demoOps: OpMetric[] = [];
  demoOps.push(
    await measureOp("health_ready", 12, 2, async () => {
      const res = await evaluateDatabaseReadiness();
      if (!res.ready) throw new Error(`Readiness failed: ${res.code}`);
    })
  );
  demoOps.push(
    await measureOp("auth_login_http_sim", 5, 1, async () => {
      const auth = await service.authenticate(
        studentUser.loginIdentifier,
        "AceDemo#2026"
      );
      if (!auth.ok) throw new Error(auth.error);
      await service.issueSessionTokenForUser(auth.data.id);
    })
  );
  demoOps.push(
    await measureOp("auth_session_lookup", 15, 2, async () => {
      const u = await service.getPublicUserById(studentUser.id);
      if (!u) throw new Error("Missing auth user");
    })
  );
  demoOps.push(
    await measureOp("student_portal_http_sim", 15, 2, async () => {
      const actor = (await service.getPublicUserById(studentUser.id))!;
      const res = await service.getStudentPortalData(actor);
      if (!res.ok) throw new Error(res.error);
    })
  );
  demoOps.push(
    await measureOp("student_calendar_http_sim", 15, 2, async () => {
      const actor = (await service.getPublicUserById(studentUser.id))!;
      const res = await service.getStudentMonthCalendar(actor, "2026-12");
      if (!res.ok) throw new Error(res.error);
    })
  );
  demoOps.push(
    await measureOp("teacher_dashboard_http_sim", 15, 2, async () => {
      const actor = (await service.getPublicUserById(authTeacher.id))!;
      const res = await service.getTeacherDashboard(actor, "2026-12-09");
      if (!res.ok) throw new Error(res.error);
    })
  );
  demoOps.push(
    await measureOp("class_overview_http_sim", 15, 2, async () => {
      const actor = (await service.getPublicUserById(authCt.id))!;
      const res = await service.getClassTeacherOverview(
        actor,
        authCt.classId!,
        "2026-12-09"
      );
      if (!res.ok) throw new Error(res.error);
    })
  );

  // Open new sessions on synthetic December weekdays so we measure true inserts & get hits
  const testDates = [
    "2026-12-21",
    "2026-12-22",
    "2026-12-23",
    "2026-12-24",
    "2026-12-25",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-04",
    "2027-01-05",
    "2027-01-06",
    "2027-01-07",
    "2027-01-08",
  ];
  let openedIdx = 0;
  let benchSessionId = "";
  demoOps.push(
    await measureOp("open_session_insert_http_sim", 10, 1, async (idx) => {
      const dateStr =
        idx < 0
          ? "2027-01-11"
          : testDates[openedIdx++ % testDates.length] ?? "2027-01-12";
      const actor = (await service.getPublicUserById(authTeacher.id))!;
      const res = await service.openOrGetPeriodSession(actor, {
        academicDate: dateStr,
        periodSeq: idx < 0 ? 1 : 2 + Math.floor(idx / testDates.length),
        subjectId: teacherRule.subjectId,
        classId: teacherRule.classId,
      });
      if (!res.ok) throw new Error(res.error);
      benchSessionId = res.data.id;
    })
  );

  demoOps.push(
    await measureOp("open_session_existing_http_sim", 15, 2, async () => {
      const actor = (await service.getPublicUserById(authTeacher.id))!;
      const res = await service.openOrGetPeriodSession(actor, {
        academicDate: "2027-01-11",
        periodSeq: 1,
        subjectId: teacherRule.subjectId,
        classId: teacherRule.classId,
      });
      if (!res.ok) throw new Error(res.error);
    })
  );

  // Sync batch of 10 student toggles
  const detail = await service.getSessionDetail(authTeacher, benchSessionId);
  if (!detail.ok) throw new Error(detail.error);
  const targetStudents = (
    detail.data as { session: { snapshot: Array<{ studentId: string }> } }
  ).session.snapshot.slice(0, 10);

  let syncIter = 0;
  demoOps.push(
    await measureOp("sync_session_batch_10_http_sim", 10, 1, async () => {
      syncIter++;
      const actor = (await service.getPublicUserById(authTeacher.id))!;
      const res = await service.syncSessionBatch(actor, {
        sessionId: benchSessionId,
        batchId: crypto.randomUUID(),
        mutations: targetStudents.map((r, mIdx) => ({
          mutationId: `bench-mut-${syncIter}-${mIdx}`,
          studentId: r.studentId,
          status: syncIter % 2 === 0 ? "present" : "absent",
        })),
      });
      if (!res.ok) throw new Error(res.error);
    })
  );

  const measureOneShotOp = async (
    name: string,
    fn: () => Promise<void>
  ): Promise<OpMetric> => {
    setPostgresContainerSqlLogging(CONTAINER_NAME, true);
    const counted = await withContainerSqlCount(CONTAINER_NAME, fn);
    setPostgresContainerSqlLogging(CONTAINER_NAME, false);
    const ms = Number(counted.durationMs.toFixed(2));
    return {
      operation: name,
      iterations: 1,
      p50Ms: ms,
      p95Ms: ms,
      maxMs: ms,
      sqlCount: counted.sqlCount,
    };
  };

  const preFinalizeDetail = await service.getSessionDetail(authTeacher, benchSessionId);
  const preFinalizeSession = (
    preFinalizeDetail.data as { session: { version: number } }
  ).session;
  demoOps.push(
    await measureOneShotOp("finalize_session_http_sim", async () => {
      const actor = (await service.getPublicUserById(authTeacher.id))!;
      const res = await service.saveOrFinalizeSession(actor, {
        sessionId: benchSessionId,
        expectedVersion: preFinalizeSession.version,
        finalize: true,
        statuses: {},
      });
      if (!res.ok) throw new Error(res.error);
    })
  );

  // Pick a pre-seeded historical finalized CS session for amendment and correction benchmarks.
  const csFinalizedSessions = state.sessions.filter(
    (s) => s.classId === authStudent.classId && s.status === "finalized"
  );
  const amendTarget = csFinalizedSessions[0] ?? state.sessions[0];
  const amendStudentId = amendTarget.snapshot[0].studentId;
  let lastAmendStatus = amendTarget.records[amendStudentId]?.status ?? "present";
  let amendCount = 0;
  demoOps.push(
    await measureOp("amend_record_http_sim", 4, 0, async () => {
      amendCount++;
      const nextStatus = lastAmendStatus === "excused" ? "present" : "excused";
      const actor = (await service.getPublicUserById(authCt.id))!;
      const res = await service.amendSessionRecord(actor, {
        sessionId: amendTarget.id,
        studentId: amendStudentId,
        newStatus: nextStatus,
        reason: `Benchmark amendment ${amendCount}`,
      });
      if (!res.ok) throw new Error(res.error);
      lastAmendStatus = nextStatus;
    })
  );

  const corrTarget =
    csFinalizedSessions.find(
      (s) =>
        s.id !== amendTarget.id &&
        Boolean(s.records[authStudent.studentId!]) &&
        !state.corrections.some(
          (c) =>
            c.sessionId === s.id &&
            c.studentId === authStudent.studentId &&
            c.status === "pending"
        )
    ) ?? amendTarget;
  const corrCurrentStatus =
    corrTarget.records[authStudent.studentId!]?.status ?? "present";
  demoOps.push(
    await measureOneShotOp("correction_submit_resolve_http_sim", async () => {
      const subActor = (await service.getPublicUserById(authStudent.id))!;
      const subRes = await service.submitCorrectionRequest(subActor, {
        sessionId: corrTarget.id,
        reason: "Benchmark medical leave certificate attached",
      });
      if (!subRes.ok) throw new Error(subRes.error);
      const revActor = (await service.getPublicUserById(authCt.id))!;
      const revRes = await service.resolveCorrection(revActor, {
        correctionId: subRes.data.id,
        decision: "approved",
        newStatus: corrCurrentStatus === "excused" ? "present" : "excused",
        resolutionNote: "Verified during benchmark",
      });
      if (!revRes.ok) throw new Error(revRes.error);
    })
  );

  report.demoTier = {
    students: state.students.length,
    sessions: state.sessions.length,
    migrationColdMs: Number(migMeasure.durationMs.toFixed(2)),
    migrationSqlCount: migMeasure.sqlCount,
    seedDemoMs: Number(seedMeasure.durationMs.toFixed(2)),
    seedDemoSqlCount: seedMeasure.sqlCount,
    seedIdempotentMs: Number(seedIdempMeasure.durationMs.toFixed(2)),
    importer42Ms: Number(import42Measure.durationMs.toFixed(2)),
    importer42SqlCount: import42Measure.sqlCount,
    operations: demoOps,
  };

  if (!skipScale) {
    // --- TIER 2 & 3: 500 and 2,000 students ---
    const scaleResults: Record<string, unknown> = {};
    for (const tier of [
      { label: "500_students", classCount: 10, studentsPerClass: 50, sessionsPerClass: 10 },
      { label: "2000_students", classCount: 40, studentsPerClass: 50, sessionsPerClass: 10 },
    ]) {
      setPostgresContainerSqlLogging(CONTAINER_NAME, false);
      await resetAndMigrateDisposableDb();
      const synthDs = generateSyntheticInstitutionDataset({
        classCount: tier.classCount,
        studentsPerClass: tier.studentsPerClass,
      });
      const synthLoaded = loadWorkspaceFromDatasetJson(synthDs);

      setPostgresContainerSqlLogging(CONTAINER_NAME, tier.classCount <= 10);
      const t0Import = performance.now();
      const impRes = await importWorkspaceStateToPostgres(synthLoaded.state, {
        operation: "synthetic_seed",
        includeSampleSessions: false,
      });
      const importMs = performance.now() - t0Import;
      setPostgresContainerSqlLogging(CONTAINER_NAME, false);

      const seededSessions = await seedSyntheticHistoricalSessions(
        envInfo.databaseUrl,
        synthLoaded.state,
        tier.sessionsPerClass
      );
      await resetAppSingletons();

      const scaleStore = new PgWorkspaceStore();
      const scaleState = await scaleStore.loadWorkspaceState();
      const scaleService = getAttendanceService();

      const sStu = scaleState.students[0];
      const sStuUser = scaleState.users.find((u) => u.id === sStu.userId)!;
      const sCtUser = scaleState.users.find(
        (u) => u.role === "class_teacher" && u.classId === sStu.classId
      )!;
      const sRule = scaleState.timetableRules.find(
        (r) => r.classId === sStu.classId && r.teacherUserId === sCtUser.id
      ) ?? scaleState.timetableRules[0];

      const tierOps: OpMetric[] = [];
      const measureScaleOp = async (
        name: string,
        iterations: number,
        fn: (idx: number) => Promise<void>
      ) => {
        setPostgresContainerSqlLogging(CONTAINER_NAME, true);
        const c = await withContainerSqlCount(CONTAINER_NAME, () => fn(-999));
        setPostgresContainerSqlLogging(CONTAINER_NAME, false);
        const t = await timeIterations(iterations, 1, fn);
        tierOps.push({
          operation: name,
          ...t,
          sqlCount: c.sqlCount,
        });
      };

      await measureScaleOp("health_ready", 8, async () => {
        const res = await evaluateDatabaseReadiness();
        if (!res.ready) throw new Error(res.code);
      });
      await measureScaleOp("auth_session_lookup", 10, async () => {
        const u = await scaleService.getPublicUserById(sStuUser.id);
        if (!u) throw new Error("Missing scale user");
      });
      await measureScaleOp("student_portal_http_sim", 8, async () => {
        const actor = (await scaleService.getPublicUserById(sStuUser.id))!;
        const res = await scaleService.getStudentPortalData(actor);
        if (!res.ok) throw new Error(res.error);
      });
      await measureScaleOp("student_calendar_http_sim", 8, async () => {
        const actor = (await scaleService.getPublicUserById(sStuUser.id))!;
        const res = await scaleService.getStudentMonthCalendar(actor, "2026-10");
        if (!res.ok) throw new Error(res.error);
      });
      await measureScaleOp("teacher_dashboard_http_sim", 8, async () => {
        const actor = (await scaleService.getPublicUserById(sCtUser.id))!;
        const res = await scaleService.getTeacherDashboard(actor, "2026-10-05");
        if (!res.ok) throw new Error(res.error);
      });
      await measureScaleOp("class_overview_http_sim", 8, async () => {
        const actor = (await scaleService.getPublicUserById(sCtUser.id))!;
        const res = await scaleService.getClassTeacherOverview(
          actor,
          sStu.classId,
          "2026-10-05"
        );
        if (!res.ok) throw new Error(res.error);
      });

      let openSeq = 0;
      let scaleSessionId = "";
      await measureScaleOp("open_session_insert_http_sim", 5, async () => {
        openSeq++;
        const actor = (await scaleService.getPublicUserById(sCtUser.id))!;
        const res = await scaleService.openOrGetPeriodSession(actor, {
          academicDate: `2026-11-${String(Math.min(28, 10 + openSeq)).padStart(2, "0")}`,
          periodSeq: 1,
          subjectId: sRule.subjectId,
          classId: sRule.classId,
        });
        if (!res.ok) throw new Error(res.error);
        scaleSessionId = res.data.id;
      });

      const batchStudents = scaleState.students
        .filter((s) => s.classId === sStu.classId)
        .slice(0, 10);
      let syncSeq = 0;
      await measureScaleOp("sync_session_batch_10_http_sim", 6, async () => {
        syncSeq++;
        const actor = (await scaleService.getPublicUserById(sCtUser.id))!;
        const res = await scaleService.syncSessionBatch(actor, {
          sessionId: scaleSessionId,
          batchId: crypto.randomUUID(),
          mutations: batchStudents.map((st, idx) => ({
            mutationId: `sc-sync-${syncSeq}-${idx}`,
            studentId: st.id,
            status: syncSeq % 2 === 0 ? "present" : "absent",
          })),
        });
        if (!res.ok) throw new Error(res.error);
      });

      scaleResults[tier.label] = {
        students: scaleState.students.length,
        classes: scaleState.classrooms?.length ?? 1,
        sessions: seededSessions.sessionsInserted,
        attendanceRecords: seededSessions.recordsInserted,
        importerMs: Number(importMs.toFixed(2)),
        importerRecordsAttempted: impRes.recordsAttempted ?? 0,
        operations: tierOps,
      };

      // Concurrency simulation at 500 students (representative multi-class load)
      if (tier.label === "500_students") {
        const concTiers = [1, 5, 10, 25, 50];
        const concList: Array<Record<string, unknown>> = [];
        const allStudents = scaleState.students.slice(0, 50);
        const allCts = scaleState.users.filter((u) => u.role === "class_teacher");

        for (const cLevel of concTiers) {
          const durations: number[] = [];
          let errors = 0;
          const t0Conc = performance.now();
          await Promise.all(
            Array.from({ length: cLevel }, async (_, idx) => {
              const tStart = performance.now();
              try {
                if (idx % 3 === 0) {
                  const ct = allCts[idx % allCts.length];
                  const actor = (await scaleService.getPublicUserById(ct.id))!;
                  const res = await scaleService.getClassTeacherOverview(
                    actor,
                    ct.classId!,
                    "2026-10-05"
                  );
                  if (!res.ok) throw new Error(res.error);
                } else if (idx % 3 === 1) {
                  const stu = allStudents[idx % allStudents.length];
                  const actor = (await scaleService.getPublicUserById(stu.userId))!;
                  const res = await scaleService.getStudentPortalData(actor);
                  if (!res.ok) throw new Error(res.error);
                } else {
                  const ct = allCts[idx % allCts.length];
                  const actor = (await scaleService.getPublicUserById(ct.id))!;
                  const res = await scaleService.getTeacherDashboard(actor, "2026-10-05");
                  if (!res.ok) throw new Error(res.error);
                }
              } catch {
                errors++;
              } finally {
                durations.push(performance.now() - tStart);
              }
            })
          );
          const wallMs = performance.now() - t0Conc;
          concList.push({
            concurrency: cLevel,
            wallMs: Number(wallMs.toFixed(2)),
            p50Ms: percentile(durations, 50),
            p95Ms: percentile(durations, 95),
            maxMs: percentile(durations, 100),
            rps: Number(((cLevel / Math.max(wallMs, 1)) * 1000).toFixed(2)),
            errors,
          });
        }
        report.concurrencyTiers = concList;
      }

      if (tier.label === "2000_students") {
        // Query a real record_id and teacher_id for EXPLAIN ANALYZE
        const sql = postgres(envInfo.databaseUrl, { max: 1 });
        const recRow = await sql<{ id: string }[]>`
          SELECT id FROM attendance_records LIMIT 1
        `;
        await sql.end({ timeout: 5 });

        report.explainPlansAt2000 = await runExplainProbes(
          envInfo.databaseUrl,
          sStu.id,
          sStuUser.id,
          sStu.classId,
          sCtUser.id,
          scaleState.institution.id,
          recRow[0]?.id ?? crypto.randomUUID()
        );
      }
    }
    report.scaleTiers = scaleResults;
  }

  await resetAppSingletons();

  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch(async (err) => {
  console.error("BENCHMARK FAILED:", err);
  await resetAppSingletons().catch(() => {});
  process.exit(1);
});
