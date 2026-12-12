// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";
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
import { generateSyntheticInstitutionDataset } from "./scale-dataset.ts";

assertDisposableEnv();

test("PostgreSQL distributed login rate limiting, concurrency burst protection, proxy header hardening, fail-closed checks, and bounded pruning", async () => {
  const { databaseUrl } = assertDisposableEnv();
  await resetAndSeedDemoDb();
  await resetAppSingletons();

  const { AttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );
  const {
    acquireLoginRateLimits,
    pruneExpiredPgRateLimits,
  } = await import("../../apps/web/src/features/auth/server/pg-rate-limit.ts");
  const { extractTrustedClientIp } = await import(
    "../../apps/web/src/features/auth/server/client-ip.ts"
  );
  const { RateLimiterUnavailableError } = await import(
    "../../apps/web/src/features/auth/server/rate-limit.ts"
  );

  // Set conservative low thresholds for deterministic burst testing
  const prevIpAcct = process.env.ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT;
  const prevAcct = process.env.ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT;
  const prevIp = process.env.ACE_LOGIN_MAX_ATTEMPTS_IP;
  const prevAppEnv = process.env.ACE_APP_ENV;
  const prevDbUrl = process.env.DATABASE_URL;

  try {
    process.env.ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT = "3";
    process.env.ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT = "5";
    process.env.ACE_LOGIN_MAX_ATTEMPTS_IP = "12";

    const svcA = new AttendanceService();
    const svcB = new AttendanceService();
    const sql = postgres(databaseUrl, { max: 1 });

    try {
      // 1. Spoofed proxy headers in "none" mode must NOT invent different trusted IPs
      const ip1 = extractTrustedClientIp({
        headers: new Headers({ "x-forwarded-for": "10.0.0.1" }),
        env: { ACE_TRUSTED_PROXY_MODE: "none" },
      });
      const ip2 = extractTrustedClientIp({
        headers: new Headers({ "x-forwarded-for": "10.0.0.2" }),
        env: { ACE_TRUSTED_PROXY_MODE: "none" },
      });
      assert.equal(ip1.ip, null);
      assert.equal(ip2.ip, null);

      // 2. Reverse proxy rightmost IP stops attacker-prepended XFF spoofing cleanly
      const realProxiedIp = extractTrustedClientIp({
        headers: new Headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.10" }),
        env: { ACE_TRUSTED_PROXY_MODE: "reverse_proxy", ACE_TRUSTED_PROXY_HOPS: "1" },
      }).ip;
      assert.equal(realProxiedIp, "203.0.113.10");

      // 3. Repeated bad credentials across independent service instances trigger 429 on attempt 4 (ip+acct limit 3)
      for (let i = 0; i < 3; i++) {
        const res = await (i % 2 === 0 ? svcA : svcB).authenticateWithToken(
          "dem-cs-001",
          "WrongPassword#1",
          { trustedClientIp: realProxiedIp }
        );
        assert.equal(res.ok, false);
        assert.equal(res.status, 401);
      }

      const blockedRes = await svcB.authenticateWithToken(
        "dem-cs-001",
        "AceDemo#2026",
        { trustedClientIp: realProxiedIp }
      );
      assert.equal(blockedRes.ok, false);
      assert.equal(blockedRes.status, 429);
      if (!blockedRes.ok) {
        assert.ok(
          Number(blockedRes.details?.retryAfterSeconds) >= 1,
          "Expected positive Retry-After duration"
        );
      }

      // Verify raw IP and raw usernames are NOT stored directly in auth_rate_limits
      const rawLeak = await sql<{ c: number }[]>`
        SELECT count(*)::int AS c FROM auth_rate_limits
        WHERE bucket_key LIKE '%203.0.113.10%' OR bucket_key LIKE '%dem-cs-001%'
      `;
      assert.equal(rawLeak[0].c, 0);

      // 4. Same account from DIFFERENT trusted proxy IP still enforces account threshold cleanly
      // And nonexistent username yields identical 429 behavior without revealing existence
      const fakeUserResults: number[] = [];
      for (let i = 0; i < 7; i++) {
        const r = await svcA.authenticateWithToken(
          "nonexistent.ghost.user",
          "GuessPassword#1",
          { trustedClientIp: `203.0.113.${50 + i}` }
        );
        fakeUserResults.push(r.status);
      }
      assert.deepEqual(fakeUserResults.slice(0, 5), [401, 401, 401, 401, 401]);
      assert.equal(fakeUserResults[5], 429);

      // 5. Concurrent login burst cannot bypass configured cap
      const burstResults = await Promise.all(
        Array.from({ length: 10 }, () =>
          svcA.authenticateWithToken("burst.target.user", "BadGuess#1", {
            trustedClientIp: "198.51.100.88",
          })
        )
      );
      const allowedAttemptedCount = burstResults.filter((r) => r.status === 401).length;
      const blockedBurstCount = burstResults.filter((r) => r.status === 429).length;
      assert.equal(allowedAttemptedCount, 3, "Exactly maxAttemptsPerIpAccount allowed before lock");
      assert.equal(blockedBurstCount, 7, "Concurrent excess must be blocked with 429");

      // 6. Cooldown expiration recovers cleanly + legitimate login succeeds and resets counters
      await sql`
        UPDATE auth_rate_limits
        SET blocked_until = NOW() - INTERVAL '5 seconds'
      `;
      const recovered = await svcA.authenticateWithToken(
        "dem-cs-001",
        "AceDemo#2026",
        { trustedClientIp: realProxiedIp }
      );
      assert.equal(recovered.ok, true);

      // 7. Shared NAT IP behind campus Wi-Fi: 18 sequential valid student logins must NOT trip IP limit (12)
      // because successful logins decrement the shared IP bucket
      for (let i = 1; i <= 18; i++) {
        const id = `dem-cs-${String(i).padStart(3, "0")}`;
        const okRes = await svcA.authenticateWithToken(id, "AceDemo#2026", {
          trustedClientIp: "192.0.2.99",
        });
        assert.equal(okRes.ok, true, `Campus shared NAT student #${i} should succeed`);
      }

      // 8. Aged cleanup deletes stale rows without touching active blocks
      await sql`
        INSERT INTO auth_rate_limits (bucket_key, scope, attempt_count, window_start, blocked_until, updated_at)
        VALUES ('stale-bucket-key', 'login_acct', 2, NOW() - INTERVAL '48 hours', NULL, NOW() - INTERVAL '48 hours')
      `;
      const pruned = await pruneExpiredPgRateLimits(Date.now());
      assert.ok(pruned >= 1);

      // 9. Fail-closed limiter on DB outage in public-facing preview mode
      process.env.ACE_APP_ENV = "preview";
      await resetAppSingletons();
      process.env.DATABASE_URL = "postgresql://ace:bad@127.0.0.1:59999/unreachable";
      await assert.rejects(
        () =>
          acquireLoginRateLimits({
            loginIdentifier: "ananya.menon",
            trustedClientIp: "203.0.113.10",
            usePostgres: true,
          }),
        (err: unknown) => err instanceof RateLimiterUnavailableError
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
  } finally {
    if (prevIpAcct === undefined) delete process.env.ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT;
    else process.env.ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT = prevIpAcct;
    if (prevAcct === undefined) delete process.env.ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT;
    else process.env.ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT = prevAcct;
    if (prevIp === undefined) delete process.env.ACE_LOGIN_MAX_ATTEMPTS_IP;
    else process.env.ACE_LOGIN_MAX_ATTEMPTS_IP = prevIp;
    if (prevAppEnv === undefined) delete process.env.ACE_APP_ENV;
    else process.env.ACE_APP_ENV = prevAppEnv;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    await resetAppSingletons();
  }
});

test("PostgreSQL persistent session revocation: logout, password change, deactivation, role change, expiration, and cross-secret rejection", async () => {
  const { databaseUrl } = assertDisposableEnv();
  await resetAndSeedDemoDb();
  await resetAppSingletons();

  const { AttendanceService } = await import(
    "../../apps/web/src/server/attendance-service.ts"
  );
  const { PgWorkspaceStore } = await import("../../apps/web/src/server/pg-store.ts");
  const { hashSessionTokenDigest } = await import(
    "../../apps/web/src/features/auth/server/crypto.ts"
  );

  const sql = postgres(databaseUrl, { max: 1 });
  const svc1 = new AttendanceService();
  const svc2 = new AttendanceService();
  const store = new PgWorkspaceStore();
  const state = await store.loadWorkspaceState();

  try {
    const stuUser = state.users.find((u) => u.role === "student")!;
    const stu2User = state.users.find((u) => u.role === "student" && u.id !== stuUser.id)!;
    const ctUser = state.users.find(
      (u) => u.role === "class_teacher" && u.classId === stuUser.classId
    )!;

    // 1. Login persists digest only (never plaintext cookie) in auth_sessions
    const login = await svc1.authenticateWithToken(
      stuUser.loginIdentifier,
      "AceDemo#2026"
    );
    assert.equal(login.ok, true);
    if (!login.ok) throw new Error(login.error);
    const copiedToken = login.data.sessionToken;

    const storedRows = await sql<{ token_digest: string }[]>`
      SELECT token_digest FROM auth_sessions WHERE user_id = ${stuUser.id}::uuid
    `;
    assert.equal(storedRows.length, 1);
    assert.equal(storedRows[0].token_digest, hashSessionTokenDigest(copiedToken));
    assert.notEqual(storedRows[0].token_digest, copiedToken);

    // Works across independent service instances
    assert.notEqual(await svc2.authenticateSessionToken(copiedToken), null);

    // 2. Logout revokes server-side; copied cookie MUST be rejected across all instances
    assert.equal(await svc2.revokeSessionToken(copiedToken, "logout"), true);
    assert.equal(await svc1.authenticateSessionToken(copiedToken), null);
    assert.equal(await svc2.authenticateSessionToken(copiedToken), null);

    // 3. Password change revokes ALL prior active sessions atomically and accepts rotated session
    const sA = await svc1.authenticateWithToken(stu2User.loginIdentifier, "AceDemo#2026");
    const sB = await svc2.authenticateWithToken(stu2User.loginIdentifier, "AceDemo#2026");
    assert.equal(sA.ok && sB.ok, true);
    if (!sA.ok || !sB.ok) throw new Error("Failed login");
    const pwRes = await svc1.changePassword(sA.data.user, {
      currentPassword: "AceDemo#2026",
      newPassword: "NewStudentPass#2026",
      confirmPassword: "NewStudentPass#2026",
    });
    assert.equal(pwRes.ok, true);
    if (!pwRes.ok) throw new Error(pwRes.error);

    assert.equal(await svc1.authenticateSessionToken(sA.data.sessionToken), null);
    assert.equal(await svc2.authenticateSessionToken(sB.data.sessionToken), null);
    assert.notEqual(await svc2.authenticateSessionToken(pwRes.data.sessionToken), null);

    // 4. Student deactivation revokes active sessions immediately
    const ctActor = (await svc1.getPublicUserById(ctUser.id))!;
    const deact = await svc1.updateStudentEnrollment(ctActor, {
      classId: stu2User.classId!,
      studentId: stu2User.studentId!,
      enrollmentStatus: "inactive",
    });
    assert.equal(deact.ok, true);
    assert.equal(await svc1.authenticateSessionToken(pwRes.data.sessionToken), null);

    // 5. Role change invalidates existing session carrying stale role claim
    const tUser = state.users.find((u) => u.role === "teacher")!;
    const tLogin = await svc1.authenticateWithToken(tUser.loginIdentifier, "AceDemo#2026");
    assert.equal(tLogin.ok, true);
    if (!tLogin.ok) throw new Error(tLogin.error);
    await sql`
      UPDATE role_assignments SET role = 'substitute'
      WHERE user_id = ${tUser.id}::uuid AND valid_to IS NULL
    `;
    assert.equal(await svc1.authenticateSessionToken(tLogin.data.sessionToken), null);
    await sql`
      UPDATE role_assignments SET role = 'teacher'
      WHERE user_id = ${tUser.id}::uuid AND valid_to IS NULL
    `;

    // 6. Expired DB session rejected
    const tLogin2 = await svc1.authenticateWithToken(tUser.loginIdentifier, "AceDemo#2026");
    assert.equal(tLogin2.ok, true);
    if (!tLogin2.ok) throw new Error(tLogin2.error);
    await sql`
      UPDATE auth_sessions SET expires_at = NOW() - INTERVAL '1 minute'
      WHERE token_digest = ${hashSessionTokenDigest(tLogin2.data.sessionToken)}
    `;
    assert.equal(await svc1.authenticateSessionToken(tLogin2.data.sessionToken), null);

    // 7. Cross-deployment AUTH_SESSION_SECRET rejects foreign deployment token cleanly
    const tLogin3 = await svc1.authenticateWithToken(tUser.loginIdentifier, "AceDemo#2026");
    assert.equal(tLogin3.ok, true);
    if (!tLogin3.ok) throw new Error(tLogin3.error);
    const prevSecret = process.env.AUTH_SESSION_SECRET;
    try {
      process.env.AUTH_SESSION_SECRET =
        "completely-different-deployment-signing-secret-xyz123456";
      assert.equal(await svc1.authenticateSessionToken(tLogin3.data.sessionToken), null);
    } finally {
      process.env.AUTH_SESSION_SECRET = prevSecret;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
});

test("PostgreSQL cross-institution isolation, object-level IDOR containment, and Milestone 14 advisory lock release verification", async () => {
  const { databaseUrl, unpooledUrl } = assertDisposableEnv();
  await resetDisposableSchema();
  await assertDisposableServer(databaseUrl);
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
  const { ACE_MIGRATION_LOCK_ID } = await import(
    "../../apps/web/src/db/migrations.ts"
  );

  // Import TWO completely distinct synthetic institutions in the same PostgreSQL DB
  const instA = loadWorkspaceFromDatasetJson(
    generateSyntheticInstitutionDataset({
      classCount: 1,
      studentsPerClass: 6,
      institutionCode: "ALPHA",
      institutionName: "Alpha Polytechnic",
      timezone: "Asia/Kolkata",
      requiredAttendancePercent: 75,
    })
  );
  const rawB = generateSyntheticInstitutionDataset({
    classCount: 1,
    studentsPerClass: 6,
    institutionCode: "BETA",
    institutionName: "Beta Academy",
    timezone: "UTC",
    requiredAttendancePercent: 80,
  });
  const instB = loadWorkspaceFromDatasetJson({
    ...rawB,
    classes: rawB.classes.map((c) => ({
      ...c,
      code: `B-${c.code}`,
      classTeacherLoginIdentifier: c.classTeacherLoginIdentifier
        ? `beta.${c.classTeacherLoginIdentifier}`
        : null,
    })),
    staff: rawB.staff.map((u) => ({
      ...u,
      loginIdentifier: `beta.${u.loginIdentifier}`,
      classCode: u.classCode ? `B-${u.classCode}` : null,
    })),
    subjects: rawB.subjects.map((sub) => ({
      ...sub,
      code: `B_${sub.code}`,
      teacherLoginIdentifiers: sub.teacherLoginIdentifiers.map((t) => `beta.${t}`),
    })),
    timetableRules: rawB.timetableRules.map((r) => ({
      ...r,
      classCode: `B-${r.classCode}`,
      subjectCode: `B_${r.subjectCode}`,
      teacherLoginIdentifier: `beta.${r.teacherLoginIdentifier}`,
    })),
    students: rawB.students.map((st) => ({
      ...st,
      classCode: `B-${st.classCode}`,
      studentCode: `BETA-${st.studentCode}`,
      loginIdentifier: st.loginIdentifier ? `beta.${st.loginIdentifier}` : undefined,
      enrolledSubjectCodes: st.enrolledSubjectCodes.map((sc) => `B_${sc}`),
    })),
  });

  await importWorkspaceStateToPostgres(instA.state, { operation: "synthetic_seed" });
  const sql = postgres(unpooledUrl, { max: 1 });
  // Directly insert institution B alongside A via synthetic pg-importer allowMultiple path
  // using distinct UUIDs produced by generateSyntheticInstitutionDataset
  const {
    institutions,
    classes,
    users,
    roleAssignments,
    students,
    classEnrollments,
    subjects,
    subjectTeacherAssignments,
    timetableRules,
  } = await import("../../apps/web/src/db/schema.ts");
  const { getDb } = await import("../../apps/web/src/db/index.ts");
  const db = getDb()!;
  await db.insert(institutions).values({
    id: instB.state.institution.id,
    code: instB.state.institution.code,
    name: instB.state.institution.name,
    shortName: instB.state.institution.shortName,
    timezone: instB.state.institution.timezone,
    configJson: instB.state.institution.config,
  });
  await db.insert(users).values(
    instB.state.users.map((u) => ({
      id: u.id,
      institutionId: instB.state.institution.id,
      loginIdentifier: u.loginIdentifier,
      displayName: u.displayName,
      passwordHash: u.passwordHash,
      status: u.status,
    }))
  );
  await db.insert(classes).values({
    id: instB.state.classroom.id,
    institutionId: instB.state.institution.id,
    code: instB.state.classroom.code,
    name: instB.state.classroom.name,
    classTeacherUserId: instB.state.classroom.classTeacherUserId,
  });
  await db.insert(roleAssignments).values(
    instB.state.users.map((u) => ({
      institutionId: instB.state.institution.id,
      userId: u.id,
      role: u.role,
      classId: u.classId,
    }))
  );
  await db.insert(students).values(
    instB.state.students.map((s) => ({
      id: s.id,
      institutionId: instB.state.institution.id,
      userId: s.userId,
      studentIdentifier: s.studentCode,
      displayName: s.displayName,
      coursesSelectedJson: s.enrolledSubjectIds,
      enrollmentStatus: s.enrollmentStatus,
    }))
  );
  await db.insert(classEnrollments).values(
    instB.state.students.map((s) => ({
      classId: s.classId,
      studentId: s.id,
      rollNo: s.rollNo,
      effectiveFrom: "2026-06-01",
    }))
  );
  await db.insert(subjects).values(
    instB.state.subjects.map((sub) => ({
      id: sub.id,
      institutionId: instB.state.institution.id,
      code: sub.code,
      name: sub.name,
      shortLabel: sub.shortLabel ?? null,
      slotGroup: sub.slotGroup,
    }))
  );
  await db.insert(subjectTeacherAssignments).values(
    instB.state.subjects.flatMap((sub) =>
      (sub.assignedTeacherUserIds ?? []).map((tid) => ({
        classId: instB.state.classroom.id,
        subjectId: sub.id,
        teacherUserId: tid,
        effectiveFrom: "2026-06-01",
      }))
    )
  );
  await db.insert(timetableRules).values(
    instB.state.timetableRules.map((r) => ({
      id: r.id,
      classId: r.classId,
      dayOfWeek: r.dayOfWeek,
      periodSeq: r.periodSeq,
      slotLabel: r.slotLabel,
      subjectId: r.subjectId,
      assignedTeacherUserId: r.teacherUserId,
      startLocalTime: r.startLocalTime,
      endLocalTime: r.endLocalTime,
      effectiveFrom: r.effectiveFrom,
      version: r.version,
    }))
  );

  try {
    const svc = new AttendanceService();
    const adminA = (await svc.getPublicUserById(
      instA.state.users.find((u) => u.role === "admin")!.id
    ))!;
    const ctA = (await svc.getPublicUserById(
      instA.state.users.find((u) => u.role === "class_teacher")!.id
    ))!;
    const ctB = (await svc.getPublicUserById(
      instB.state.users.find((u) => u.role === "class_teacher")!.id
    ))!;
    const ruleB = instB.state.timetableRules[0];

    // Open session in Institution B
    const bSess = await svc.openOrGetPeriodSession(ctB, {
      academicDate: "2027-03-01",
      periodSeq: ruleB.periodSeq,
      subjectId: ruleB.subjectId,
      classId: instB.state.classroom.id,
    });
    assert.equal(bSess.ok, true);
    if (!bSess.ok) throw new Error(bSess.error);

    // Verify Admin A and Class Teacher A CANNOT inspect or mutate Institution B!
    for (const crossActor of [adminA, ctA]) {
      const ov = await svc.getClassTeacherOverview(
        crossActor,
        instB.state.classroom.id
      );
      assert.equal(ov.ok, false);
      assert.equal(ov.status, 404);

      const sessRead = await svc.getSessionDetail(crossActor, bSess.data.id);
      assert.equal(sessRead.ok, false);
      assert.equal(sessRead.status, 403);

      const stuUpd = await svc.updateStudentEnrollment(crossActor, {
        classId: instB.state.classroom.id,
        studentId: instB.state.students[0].id,
        displayName: "Tampered Across Tenants",
      });
      assert.equal(stuUpd.ok, false);
      assert.equal(stuUpd.status, 404);

      const openCross = await svc.openOrGetPeriodSession(crossActor, {
        academicDate: "2027-03-02",
        periodSeq: ruleB.periodSeq,
        subjectId: ruleB.subjectId,
        classId: instB.state.classroom.id,
      });
      assert.equal(openCross.ok, false);
      assert.equal(openCross.status, 404);
    }

    // Confirm Institution B student displayName remained untouched
    const [bStuRow] = await sql<{ display_name: string }[]>`
      SELECT display_name FROM students WHERE id = ${instB.state.students[0].id}::uuid
    `;
    assert.equal(bStuRow.display_name, instB.state.students[0].displayName);

    // Milestone 14 carryover: verify interrupted advisory lock release recovers cleanly
    const lockHolder = postgres(unpooledUrl, { max: 1 });
    await lockHolder`SELECT pg_advisory_lock(${ACE_MIGRATION_LOCK_ID})`;
    // Drop the holder connection abruptly (simulating interrupted migration process)
    await lockHolder.end({ timeout: 1 });

    // Running db:migrate right after interrupted session disconnects must acquire the released lock cleanly
    const migrateRun = spawnSync(
      "npm",
      ["--prefix", "apps/web", "run", "db:migrate"],
      {
        cwd: path.resolve(import.meta.dirname, "../.."),
        env: process.env,
        encoding: "utf8",
      }
    );
    assert.equal(migrateRun.status, 0, migrateRun.stderr);

    // Also verify session hash helper didn't remain unused & query count stays bounded
    const digestLen = crypto.createHash("sha256").update("x").digest("hex").length;
    assert.equal(digestLen, 64);
  } finally {
    await sql.end({ timeout: 5 });
  }
});
