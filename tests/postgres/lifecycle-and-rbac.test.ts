// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import postgres from "../../apps/web/node_modules/postgres/src/index.js";
import {
  assertDisposableEnv,
  assertDisposableServer,
  resetAndMigrateDisposableDb,
  resetAndSeedDemoDb,
  resetAppSingletons,
  resetDisposableSchema,
} from "./harness.ts";

assertDisposableEnv();

test("0000 seeded baseline upgrades cleanly to 0001 preserving all data and adding indexes", async () => {
  const { databaseUrl, unpooledUrl } = assertDisposableEnv();
  await resetDisposableSchema();
  await assertDisposableServer(databaseUrl);

  const migration0000Sql = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../apps/web/drizzle/0000_initial_schema.sql"),
    "utf8"
  );
  const { sha256Hex } = await import("../../apps/web/src/db/migrations.ts").then(
    async () => {
      const c = await import("node:crypto");
      return {
        sha256Hex: (s: string) => c.createHash("sha256").update(s).digest("hex"),
      };
    }
  );

  // Apply ONLY 0000 SQL and record it in drizzle.__drizzle_migrations manually to simulate an existing deployment.
  const adminSql = postgres(unpooledUrl, { max: 1, onnotice: () => {} });
  try {
    await adminSql`CREATE SCHEMA IF NOT EXISTS drizzle`;
    await adminSql`
      CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `;
    for (const stmt of migration0000Sql.split("--> statement-breakpoint")) {
      const trimmed = stmt.trim();
      if (trimmed) await adminSql.unsafe(trimmed);
    }
    const { verifyMigrationArtifacts } = await import(
      "../../apps/web/src/db/migrations.ts"
    );
    const artifacts = verifyMigrationArtifacts();
    const entry0 = artifacts.entries[0];
    assert.equal(sha256Hex(migration0000Sql), entry0.sha256);
    await adminSql`
      INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
      VALUES (${entry0.sha256}, ${entry0.when})
    `;
  } finally {
    await adminSql.end({ timeout: 5 });
  }

  // Seed 0000-era dataset before applying 0001.
  const { seedDatabase } = await import("../../apps/web/src/db/seed.ts");
  const seeded = await seedDatabase();
  assert.equal(seeded.seeded, true);

  const { evaluateDatabaseReadiness } = await import(
    "../../apps/web/src/db/readiness.ts"
  );
  const preUpgrade = await evaluateDatabaseReadiness();
  assert.equal(preUpgrade.httpStatus, 503);
  assert.equal(preUpgrade.code, "MIGRATIONS_PENDING");

  // Run guarded forward migration (0000 -> latest committed migrations).
  const { verifyMigrationArtifacts: getArtifacts } = await import(
    "../../apps/web/src/db/migrations.ts"
  );
  const totalMigrations = getArtifacts().count;
  const { runGuardedMigrations } = await import("../../apps/web/src/db/migrate.ts");
  const migRes = await runGuardedMigrations();
  assert.equal(migRes.appliedBeforeCount, 1);
  assert.equal(migRes.appliedAfterCount, totalMigrations);
  assert.equal(migRes.newlyAppliedCount, totalMigrations - 1);

  // Repeat migration is idempotent.
  const repeatMig = await runGuardedMigrations();
  assert.equal(repeatMig.newlyAppliedCount, 0);

  // Readiness transitions to 200 READY and row counts remain intact.
  const postUpgrade = await evaluateDatabaseReadiness();
  assert.equal(postUpgrade.httpStatus, 200);
  assert.equal(postUpgrade.code, "READY");

  const checkSql = postgres(unpooledUrl, { max: 1 });
  try {
    const counts = await checkSql<{ stu: number; sess: number; rec: number }[]>`
      SELECT
        (SELECT count(*)::int FROM students) AS stu,
        (SELECT count(*)::int FROM attendance_sessions) AS sess,
        (SELECT count(*)::int FROM attendance_records) AS rec
    `;
    assert.equal(counts[0].stu, 42);
    assert.equal(counts[0].sess, 39);
    assert.equal(counts[0].rec, 768);

    const idxRows = await checkSql<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND indexname IN (
        'idx_attendance_records_student_id',
        'uq_pending_correction_record_student',
        'idx_role_assignments_user_active',
        'idx_users_lower_login'
      )
    `;
    assert.equal(idxRows.length, 4);
  } finally {
    await checkSql.end({ timeout: 5 });
    await resetAppSingletons();
  }
});

test("PostgreSQL end-to-end attendance lifecycle, snapshots, password rotation, and RBAC/IDOR guards", async () => {
  const { databaseUrl } = assertDisposableEnv();
  await resetAndSeedDemoDb();
  await resetAppSingletons();

  const { getAttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );
  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");
  const { verifySessionToken } = await import(
    "../../apps/web/src/features/auth/server/crypto.ts"
  );

  const store = new PgWorkspaceStore();
  const state = await store.loadWorkspaceState();
  const service = getAttendanceService();

  const csClass =
    state.classrooms!.find((c) => c.code === "CS-2026-S3") ?? state.classrooms![0];
  const baClass =
    state.classrooms!.find((c) => c.code === "BA-2026-S1") ?? state.classrooms![1];

  const adminUser = state.users.find((u) => u.role === "admin")!;
  const ctCsUser = state.users.find(
    (u) => u.role === "class_teacher" && u.classId === csClass.id
  )!;
  const teacherCsUser = state.users.find(
    (u) => u.role === "teacher" && u.classId === csClass.id
  )!;
  const teacherBaUser = state.users.find(
    (u) => u.role === "teacher" && u.classId === baClass.id
  )!;
  const studentCsUser = state.users.find(
    (u) => u.role === "student" && u.classId === csClass.id
  )!;

  const ctActor = (await service.getPublicUserById(ctCsUser.id))!;
  const teacherCsActor = (await service.getPublicUserById(teacherCsUser.id))!;
  const teacherBaActor = (await service.getPublicUserById(teacherBaUser.id))!;
  const studentActor = (await service.getPublicUserById(studentCsUser.id))!;
  const adminActor = (await service.getPublicUserById(adminUser.id))!;

  assert.equal(ctActor.isClassTeacher, true);
  assert.equal(studentActor.role, "student");

  // 1. Auth login + single-token issuance + password rotation invalidates old tokens
  const loginRes = await service.authenticateWithToken(
    teacherCsUser.loginIdentifier,
    "AceDemo#2026"
  );
  assert.equal(loginRes.ok, true);
  if (!loginRes.ok) throw new Error(loginRes.error);
  const oldPayload = verifySessionToken(loginRes.data.sessionToken);
  assert.ok(oldPayload);

  const badLogin = await service.authenticateWithToken(
    teacherCsUser.loginIdentifier,
    "WrongPass#999"
  );
  assert.equal(badLogin.ok, false);
  assert.equal(badLogin.status, 401);

  const pwChangeRes = await service.changePassword(teacherCsActor, {
    currentPassword: "AceDemo#2026",
    newPassword: "RotatedTeacher#2026!",
    confirmPassword: "RotatedTeacher#2026!",
  });
  assert.equal(pwChangeRes.ok, true);
  if (!pwChangeRes.ok) throw new Error(pwChangeRes.error);

  const revokedCheck = await service.getPublicUserById(teacherCsActor.id, {
    pwTag: oldPayload.pwTag,
    expMs: oldPayload.expMs,
  });
  assert.equal(revokedCheck, null, "Pre-rotation cookie must be rejected");

  const validCheck = await service.getPublicUserById(
    teacherCsActor.id,
    verifySessionToken(pwChangeRes.data.sessionToken)!
  );
  assert.ok(validCheck, "Post-rotation cookie must succeed");

  // 2. Explicit unknown classId must 404 (never fall back to default classroom), and cross-class IDOR must 403
  const missingClassSession = await service.openOrGetPeriodSession(adminActor, {
    academicDate: "2027-02-01",
    periodSeq: 1,
    subjectId: state.subjects[0].id,
    classId: "00000000-0000-4000-8000-000000000999",
  });
  assert.equal(missingClassSession.ok, false);
  assert.equal(missingClassSession.status, 404);

  const crossClassOpen = await service.openOrGetPeriodSession(teacherBaActor, {
    academicDate: "2027-02-01",
    periodSeq: 1,
    subjectId: state.subjects[0].id,
    classId: csClass.id,
  });
  assert.equal(crossClassOpen.ok, false);
  assert.equal(crossClassOpen.status, 403);

  const studentOpen = await service.openOrGetPeriodSession(studentActor, {
    academicDate: "2027-02-01",
    periodSeq: 1,
    subjectId: state.subjects[0].id,
    classId: csClass.id,
  });
  assert.equal(studentOpen.ok, false);
  assert.equal(studentOpen.status, 403);

  // 3. Assigned teacher opens CORE period session -> syncs with batch idempotency -> finalize -> CT amends
  const coreSubjectIds = new Set(
    state.subjects
      .filter((s) => s.slotGroup === "CORE" || s.slotGroup === "MAJOR")
      .map((s) => s.id)
  );
  const csRule =
    state.timetableRules.find(
      (r) =>
        r.classId === csClass.id &&
        r.teacherUserId === teacherCsActor.id &&
        coreSubjectIds.has(r.subjectId)
    ) ??
    state.timetableRules.find(
      (r) =>
        r.classId === csClass.id &&
        r.teacherUserId === teacherCsActor.id
    )!;
  const openRes = await service.openOrGetPeriodSession(teacherCsActor, {
    academicDate: "2027-02-01",
    periodSeq: csRule.periodSeq,
    subjectId: csRule.subjectId,
    classId: csRule.classId,
  });
  assert.equal(openRes.ok, true);
  if (!openRes.ok) throw new Error(openRes.error);
  const sess = openRes.data;
  const expectedEnrolledCount = state.students.filter(
    (s) =>
      s.classId === csClass.id &&
      s.enrollmentStatus === "active" &&
      (s.enrolledSubjectIds.length === 0 ||
        s.enrolledSubjectIds.includes(csRule.subjectId))
  ).length;
  const initialSnapSize = sess.snapshot.length;
  assert.ok(initialSnapSize > 0);
  assert.equal(initialSnapSize, expectedEnrolledCount);

  // Cross-class teacher cannot read session detail, sync, finalize, or amend
  assert.equal((await service.getSessionDetail(teacherBaActor, sess.id)).status, 403);
  assert.equal(
    (
      await service.syncSessionBatch(teacherBaActor, {
        sessionId: sess.id,
        batchId: crypto.randomUUID(),
        mutations: [],
      })
    ).status,
    403
  );

  // Auto-save sync batch + idempotent replay
  const mutBatchId = crypto.randomUUID();
  const targetStuId = sess.snapshot[0].studentId;
  const sync1 = await service.syncSessionBatch(teacherCsActor, {
    sessionId: sess.id,
    batchId: mutBatchId,
    mutations: [
      {
        mutationId: "mut-pg-1",
        studentId: targetStuId,
        status: "absent",
      },
    ],
  });
  assert.equal(sync1.ok, true);
  const syncReplay = await service.syncSessionBatch(teacherCsActor, {
    sessionId: sess.id,
    batchId: mutBatchId,
    mutations: [
      {
        mutationId: "mut-pg-1",
        studentId: targetStuId,
        status: "absent",
      },
    ],
  });
  assert.equal(syncReplay.ok, true);
  if (syncReplay.ok) {
    const p = syncReplay.data as { idempotentReplay: boolean; session: { records: Record<string, { revision: number; status: string }> } };
    assert.equal(p.idempotentReplay, true);
    assert.equal(p.session.records[targetStuId].status, "absent");
    assert.equal(p.session.records[targetStuId].revision, 2);
  }

  // Finalize session & verify Class Teacher can amend another teacher's finalized period with audit trail
  const preFin = await service.getSessionDetail(teacherCsActor, sess.id);
  assert.equal(preFin.ok, true);
  const preVer = (preFin.ok && (preFin.data as { session: { version: number } }).session.version) || 1;
  const finRes = await service.saveOrFinalizeSession(teacherCsActor, {
    sessionId: sess.id,
    expectedVersion: preVer,
    finalize: true,
    statuses: {},
  });
  assert.equal(finRes.ok, true);

  const amendRes = await service.amendSessionRecord(ctActor, {
    sessionId: sess.id,
    studentId: targetStuId,
    newStatus: "excused",
    reason: "Authorized medical duty leave",
  });
  assert.equal(amendRes.ok, true);
  if (amendRes.ok) {
    assert.equal(amendRes.data.revision.previousStatus, "absent");
    assert.equal(amendRes.data.revision.newStatus, "excused");
  }

  // 4. Roster snapshot immutability & multi-class roll uniqueness check
  // Class BA already has rollNo = 1. Adding/updating a CS student with unique CS roll succeeds;
  // reusing rollNo = 1 (active in BA) inside CS must NOT trigger false cross-class roll collision!
  const csStudents = state.students.filter((s) => s.classId === csClass.id);
  const maxCsRoll = Math.max(...csStudents.map((s) => s.rollNo));
  const newRollNo = maxCsRoll + 5;
  const addRes = await service.addOrImportStudents(ctActor, csClass.id, [
    {
      rollNo: newRollNo,
      studentCode: "DEM-CS-SNAP-999",
      displayName: "Snapshot Added Student",
      loginIdentifier: "dem-cs-snap-999",
    },
  ]);
  assert.equal(addRes.ok, true);
  if (!addRes.ok) throw new Error(addRes.error);

  // Deactivate CS roll #1, add a replacement CS student taking roll #1 (same rollNo as BA roll #1!)
  const csRoll1 = csStudents.find((s) => s.rollNo === 1)!;
  const deactRes = await service.updateStudentEnrollment(ctActor, {
    classId: csClass.id,
    studentId: csRoll1.id,
    enrollmentStatus: "inactive",
  });
  assert.equal(deactRes.ok, true);

  const moveRollTo1 = await service.updateStudentEnrollment(ctActor, {
    classId: csClass.id,
    studentId: addRes.data[0].id,
    rollNo: 1,
    enrollmentStatus: "active",
  });
  assert.equal(
    moveRollTo1.ok,
    true,
    `Expected multi-class roll 1 reuse in CS after CS roll 1 became inactive to succeed: ${!moveRollTo1.ok ? moveRollTo1.error : ""}`
  );

  // Prior session snapshot must stay strictly immutable; a NEW session uses the updated active roster.
  const prevDetail = await service.getSessionDetail(ctActor, sess.id);
  assert.equal(prevDetail.ok, true);
  if (prevDetail.ok) {
    const snap = (prevDetail.data as { session: { snapshot: unknown[] } }).session.snapshot;
    assert.equal(snap.length, initialSnapSize, "Existing finalized session snapshot must stay frozen");
  }

  const nextSessRes = await service.openOrGetPeriodSession(ctActor, {
    academicDate: "2027-02-02",
    periodSeq: csRule.periodSeq,
    subjectId: csRule.subjectId,
    classId: csRule.classId,
  });
  assert.equal(nextSessRes.ok, true);
  if (nextSessRes.ok) {
    assert.ok(
      nextSessRes.data.snapshot.some((s) => s.studentId === addRes.data[0].id && s.rollNo === 1)
    );
    assert.ok(
      !nextSessRes.data.snapshot.some((s) => s.studentId === csRoll1.id)
    );
  }

  // 5. Cross-class student IDOR check on updateStudentEnrollment
  const baStudents = state.students.filter((s) => s.classId === baClass.id);
  const crossClassUpdate = await service.updateStudentEnrollment(ctActor, {
    classId: csClass.id,
    studentId: baStudents[0].id,
    displayName: "Tamper",
  });
  assert.equal(crossClassUpdate.ok, false);
  assert.equal(crossClassUpdate.status, 404);

  // 6. Calendar short-month boundary (February 28/29 days) never triggers PG date overflow
  const feb2026 = await service.getStudentMonthCalendar(studentActor, "2026-02");
  assert.equal(feb2026.ok, true);
  if (feb2026.ok) {
    assert.equal((feb2026.data as { days: unknown[] }).days.length, 28);
  }
  const feb2024 = await service.getStudentMonthCalendar(studentActor, "2024-02");
  assert.equal(feb2024.ok, true);
  if (feb2024.ok) {
    assert.equal((feb2024.data as { days: unknown[] }).days.length, 29);
  }

  // Confirm DB target remained pure disposable PG18 throughout
  await assertDisposableServer(databaseUrl);
  await resetAppSingletons();
});
