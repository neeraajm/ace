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
  resolveRuntimeSecurityProfile,
  resolveStorageMode,
  validateConfiguredSessionSecret,
} from "../apps/web/src/db/storage-mode.ts";
import { isProductionExecutionEnvironment } from "../apps/web/src/db/env-guard.ts";
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "../apps/web/src/features/auth/server/crypto.ts";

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
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      ctx.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(new URL(ctx.parentURL).pathname);
      const hit = resolveTsTarget(path.resolve(parentDir, specifier));
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    return nextResolve(specifier, ctx);
  },
  load(url, ctx, nextLoad) {
    if (url.endsWith(".json")) {
      const content = fs.readFileSync(new URL(url), "utf8");
      return {
        format: "module",
        source: `export default ${content};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, ctx);
  },
});

test("runtime security profile separates public preview exposure from database environment classification", () => {
  const previewWithDevDb = resolveRuntimeSecurityProfile({
    ACE_APP_ENV: "preview",
    ACE_DB_ENV: "development",
    ATTENDANCE_POC_MODE: "true", // even if accidentally true, preview fails closed
    NODE_ENV: "production",
  });
  assert.equal(previewWithDevDb.runtimeExposure, "preview");
  assert.equal(previewWithDevDb.isPublicFacing, true);
  assert.equal(previewWithDevDb.isDbProduction, false);
  assert.equal(previewWithDevDb.allowDemoHelpers, false);
  assert.equal(previewWithDevDb.requireStrongSessionSecret, true);
  assert.equal(previewWithDevDb.failClosedRateLimiter, true);
  assert.equal(
    isProductionExecutionEnvironment({
      ACE_APP_ENV: "preview",
      ACE_DB_ENV: "development",
      ATTENDANCE_POC_MODE: "false",
      NODE_ENV: "production",
    }),
    false
  );

  // Preview refuses JSON storage fallback cleanly
  assert.throws(
    () =>
      resolveStorageMode({
        ACE_APP_ENV: "preview",
        ACE_DB_ENV: "development",
        ACE_STORAGE_MODE: "json",
        DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      }),
    /Refusing to start with ACE_STORAGE_MODE=json in a preview deployment/
  );

  // Weak or placeholder secrets fail closed in preview & production
  for (const badSecret of [
    "",
    "dev-only-change-before-pilot",
    "dev-attendance-session-secret-change-me",
    "short-secret",
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  ]) {
    assert.throws(() =>
      validateConfiguredSessionSecret({
        ACE_APP_ENV: "preview",
        AUTH_SESSION_SECRET: badSecret,
      })
    );
  }

  const goodSecret = "f8b4d29a1c6e703f2d5b8a4e91c30d7a6f2e5b8c9a1d4f7e0b3c6a9d2f5e8a1b";
  assert.equal(
    validateConfiguredSessionSecret({
      ACE_APP_ENV: "preview",
      AUTH_SESSION_SECRET: goodSecret,
    }),
    goodSecret
  );
});

test("password hashing bounds reject malformed/oversized inputs and run representative dummy work", () => {
  const h1 = hashPassword("UniqueStudentPass#99");
  const h2 = hashPassword("UniqueStudentPass#99");
  assert.notEqual(h1, h2, "Unique per-user random salt expected");
  assert.equal(h1.startsWith("argon2id$19456$2$1$"), true);
  assert.equal(verifyPassword("UniqueStudentPass#99", h1), true);
  assert.equal(verifyPassword("WrongPass#99", h1), false);
  assert.equal(verifyPassword("x".repeat(300), h1), false);

  // Reject memory-exhaustion poisoned hash parameters
  const poisoned = "argon2id$999999999$50$8$aaaaaaaaaaaaaaaa$bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  assert.equal(verifyPassword("anything", poisoned), false);

  // Dummy verification should run safely without throwing
  assert.doesNotThrow(() => verifyDummyPassword("nonexistent-probe"));
});

test("trusted proxy client IP extraction rejects spoofed forwarding headers unless explicitly trusted", async () => {
  const { computeRateLimitBucketKey, extractTrustedClientIp } = await import(
    "../apps/web/src/features/auth/server/client-ip.ts"
  );

  const spoofHeaders = new Headers({
    "x-forwarded-for": "1.2.3.4, 198.51.100.77",
    "x-real-ip": "9.9.9.9",
  });

  // Direct/untrusted mode ignores untrusted X-Forwarded-For / X-Real-IP cleanly
  const untrusted = extractTrustedClientIp({
    headers: spoofHeaders,
    env: { ACE_TRUSTED_PROXY_MODE: "none" },
  });
  assert.deepEqual(untrusted, { ip: null, trusted: false, mode: "none" });

  // Reverse proxy mode picks rightmost proxy-appended hop, ignoring attacker-prepended IP
  const reverseProxy = extractTrustedClientIp({
    headers: spoofHeaders,
    env: { ACE_TRUSTED_PROXY_MODE: "reverse_proxy", ACE_TRUSTED_PROXY_HOPS: "1" },
  });
  assert.equal(reverseProxy.ip, "198.51.100.77");
  assert.equal(reverseProxy.trusted, true);

  // Vercel mode uses platform-set headers safely
  const vercel = extractTrustedClientIp({
    headers: new Headers({
      "x-vercel-forwarded-for": "1.2.3.4, 203.0.113.55",
    }),
    env: { ACE_TRUSTED_PROXY_MODE: "vercel" },
  });
  assert.equal(vercel.ip, "203.0.113.55");
  assert.equal(vercel.trusted, true);

  // Keyed digest never exposes raw IP or login string
  const key = computeRateLimitBucketKey("login_ip", "203.0.113.55", {
    AUTH_SESSION_SECRET: "unit-test-hmac-key-0123456789abcdef",
  });
  assert.equal(key.includes("203.0.113.55"), false);
  assert.ok(key.startsWith("login_ip:"));
});

test("bounded JSON stops reading oversized streams without trusting Content-Length", async () => {
  const { readBoundedJsonBody } = await import(
    "../apps/web/src/features/auth/server/origin.ts"
  );
  for (const contentLength of [undefined, "1"]) {
    let chunksRead = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksRead++;
        controller.enqueue(new Uint8Array(1024).fill(32));
        if (chunksRead === 20) controller.close();
      },
      cancel() { cancelled = true; },
    });
    const headers = new Headers({ "content-type": "application/json" });
    if (contentLength) headers.set("content-length", contentLength);
    const request = new Request("https://ace.example.edu/api/v1/auth/login", {
      method: "POST", headers, body, duplex: "half",
    } as RequestInit);
    const result = await readBoundedJsonBody(request, 2048);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 413);
    assert.ok(chunksRead < 20, "must reject before consuming the full body");
    assert.equal(cancelled, true);
  }

  const encoded = new TextEncoder().encode(JSON.stringify({ value: "é🙂" }));
  const request = new Request("https://ace.example.edu/api/v1/auth/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: new ReadableStream({ start(controller) {
      for (const byte of encoded) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    } }), duplex: "half",
  } as RequestInit);
  assert.deepEqual(await readBoundedJsonBody(request, encoded.length), {
    ok: true, data: { value: "é🙂" },
  });
});

test("CSRF same-origin validation, bounded JSON parsing, and strict security headers hold cleanly", async () => {
  const { readBoundedJsonBody, verifySameOriginMutationRequest } = await import(
    "../apps/web/src/features/auth/server/origin.ts"
  );
  const { buildBaselineSecurityHeaders, buildContentSecurityPolicy } = await import(
    "../apps/web/src/lib/security/headers.ts"
  );

  // Safe GET allowed
  assert.equal(
    verifySameOriginMutationRequest({
      method: "GET",
      headers: new Headers({ origin: "https://evil.example" }),
      nextUrlOrigin: "https://ace.example.edu",
    }).ok,
    true
  );

  // Cross-site Fetch Metadata blocked
  const crossSite = verifySameOriginMutationRequest({
    method: "POST",
    headers: new Headers({
      host: "ace.example.edu",
      "sec-fetch-site": "cross-site",
      origin: "https://ace.example.edu",
      "content-type": "application/json",
    }),
    nextUrlOrigin: "https://ace.example.edu",
    requireJsonContentType: true,
  });
  assert.equal(crossSite.ok, false);
  if (!crossSite.ok) assert.equal(crossSite.status, 403);

  // Untrusted Origin blocked
  const badOrigin = verifySameOriginMutationRequest({
    method: "POST",
    headers: new Headers({
      host: "ace.example.edu",
      origin: "https://evil.attacker.example",
      "content-type": "application/json",
    }),
    nextUrlOrigin: "https://ace.example.edu",
    requireJsonContentType: true,
  });
  assert.equal(badOrigin.ok, false);
  if (!badOrigin.ok) assert.equal(badOrigin.status, 403);

  // Same-origin POST + JSON passes
  const sameOriginOk = verifySameOriginMutationRequest({
    method: "POST",
    headers: new Headers({
      host: "ace.example.edu",
      origin: "https://ace.example.edu",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    }),
    nextUrlOrigin: "https://ace.example.edu",
    requireJsonContentType: true,
  });
  assert.equal(sameOriginOk.ok, true);

  // Non-JSON form Content-Type blocked with 415
  const formContent = verifySameOriginMutationRequest({
    method: "POST",
    headers: new Headers({
      host: "ace.example.edu",
      origin: "https://ace.example.edu",
      "content-type": "application/x-www-form-urlencoded",
    }),
    nextUrlOrigin: "https://ace.example.edu",
    requireJsonContentType: true,
  });
  assert.equal(formContent.ok, false);
  if (!formContent.ok) assert.equal(formContent.status, 415);

  // Bounded body rejects > maxBytes cleanly with 413
  const bigReq = new Request("https://ace.example.edu/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pad: "a".repeat(20_000) }),
  });
  const bigRes = await readBoundedJsonBody(bigReq, 4096);
  assert.equal(bigRes.ok, false);
  if (!bigRes.ok) assert.equal(bigRes.status, 413);

  // CSP excludes unsafe-eval/unsafe-inline scripts in production mode
  const csp = buildContentSecurityPolicy({
    nonce: "testnonce123",
    isDevelopment: false,
    isHttps: true,
  });
  assert.ok(csp.includes("'nonce-testnonce123' 'strict-dynamic'"));
  assert.equal(csp.includes("unsafe-eval"), false);
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.includes("upgrade-insecure-requests"));

  const secHdrs = buildBaselineSecurityHeaders({
    isDevelopment: false,
    isHttps: true,
    isSensitiveRoute: true,
  });
  assert.equal(secHdrs["X-Content-Type-Options"], "nosniff");
  assert.equal(secHdrs["X-Frame-Options"], "DENY");
  assert.ok(secHdrs["Cache-Control"]?.includes("no-store"));
  assert.ok(secHdrs["Strict-Transport-Security"]?.includes("max-age="));
});

test("server-side session revocation on logout, role/status change, CSV formula neutralization, and strict subject/CR authorization", async () => {
  const { AttendanceService } = await import(
    "../apps/web/src/server/attendance-service.ts"
  );
  const { buildInitialWorkspaceState, SYNTHETIC_DEMO_PASSWORD } = await import(
    "../apps/web/src/server/fixtures/seed-data.ts"
  );
  const { sanitizeCsvCell } = await import(
    "../apps/web/src/features/academics/class-overview.ts"
  );

  // Spreadsheet formula injection neutralization + RFC-4180 quoting
  assert.equal(sanitizeCsvCell("=CMD|'/C calc'!A0"), "'=CMD|'/C calc'!A0");
  assert.equal(sanitizeCsvCell("=SUM(A1,B1)"), `"'=SUM(A1,B1)"`);
  assert.equal(sanitizeCsvCell("+1+1"), "'+1+1");
  assert.equal(sanitizeCsvCell("-10"), "'-10");
  assert.equal(sanitizeCsvCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(sanitizeCsvCell("Normal Name"), "Normal Name");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-sec-unit-"));
  const storePath = path.join(tmpDir, "workspace.json");
  try {
    const initial = buildInitialWorkspaceState();
    fs.writeFileSync(storePath, JSON.stringify(initial, null, 2));
    const service = new AttendanceService({
      jsonStore: { filePath: storePath, isolated: true },
    });

    const stuUser = initial.users.find((u) => u.role === "student")!;
    const ctUser = initial.users.find((u) => u.role === "class_teacher")!;
    const teacherUsers = initial.users.filter((u) => u.role === "teacher");
    assert.ok(teacherUsers.length >= 2);
    const teacherA = teacherUsers[0];
    const teacherB = teacherUsers[1];

    // 1. Login issues tracked server session, logout revokes copied token immediately
    const login = await service.authenticateWithToken(
      stuUser.loginIdentifier,
      SYNTHETIC_DEMO_PASSWORD
    );
    assert.equal(login.ok, true);
    if (!login.ok) return;
    const copiedToken = login.data.sessionToken;
    assert.notEqual(await service.authenticateSessionToken(copiedToken), null);

    assert.equal(await service.revokeSessionToken(copiedToken, "logout"), true);
    assert.equal(
      await service.authenticateSessionToken(copiedToken),
      null,
      "Copied session token MUST fail after server logout revocation"
    );

    // 2. Role change revokes pre-change token automatically
    const ctLogin = await service.authenticateWithToken(
      ctUser.loginIdentifier,
      SYNTHETIC_DEMO_PASSWORD
    );
    assert.equal(ctLogin.ok, true);
    if (!ctLogin.ok) return;
    const ctToken = ctLogin.data.sessionToken;
    const roleChangedPath = path.join(tmpDir, "workspace-role-changed.json");
    const diskState = JSON.parse(fs.readFileSync(storePath, "utf8")) as {
      users: Array<{ id: string; role: string }>;
    };
    diskState.users.find((u) => u.id === ctUser.id)!.role = "teacher";
    fs.writeFileSync(roleChangedPath, JSON.stringify(diskState, null, 2));
    const serviceAfterRoleChange = new AttendanceService({
      jsonStore: { filePath: roleChangedPath, isolated: true },
    });
    assert.equal(
      await serviceAfterRoleChange.authenticateSessionToken(ctToken),
      null,
      "Token carrying stale role_at_issue must be rejected"
    );

    const stuLogin2 = await service.authenticateWithToken(
      stuUser.loginIdentifier,
      SYNTHETIC_DEMO_PASSWORD
    );
    assert.equal(stuLogin2.ok, true);
    if (!stuLogin2.ok) return;
    const ctActor = (await service.getPublicUserById(ctUser.id))!;
    const deactivateRes = await service.updateStudentEnrollment(ctActor, {
      classId: stuUser.classId!,
      studentId: stuUser.studentId!,
      enrollmentStatus: "inactive",
    });
    assert.equal(deactivateRes.ok, true);
    assert.equal(
      await service.authenticateSessionToken(stuLogin2.data.sessionToken),
      null,
      "Deactivated student session must be rejected immediately"
    );

    // 3. Students cannot bypass authorization via CSV previewOnly endpoint
    const stuActor = login.data.user;
    const previewDenied = await service.previewStudentRosterCsv(
      stuActor,
      initial.classroom.id,
      "1,CODE1,Fake Student"
    );
    assert.equal(previewDenied.ok, false);
    if (!previewDenied.ok) assert.equal(previewDenied.status, 403);

    // 4. Subject Teacher A cannot read Subject Teacher B's unrelated subject session in same class
    const sessOwnedByA = initial.sessions.find((s) => s.teacherUserId === teacherA.id);
    if (sessOwnedByA) {
      const subForSess = initial.subjects.find((sub) => sub.id === sessOwnedByA.subjectId);
      if (subForSess && !subForSess.assignedTeacherUserIds?.includes(teacherB.id)) {
        const bActor = (await service.getPublicUserById(teacherB.id))!;
        const detailForbidden = await service.getSessionDetail(bActor, sessOwnedByA.id);
        assert.equal(detailForbidden.ok, false);
        if (!detailForbidden.ok) assert.equal(detailForbidden.status, 403);
      }
    }

    // 5. Malformed date & out-of-range calendar month rejected with 400
    const badDateDash = await service.getTeacherDashboard(ctActor, "2026-02-31");
    assert.equal(badDateDash.ok, false);
    if (!badDateDash.ok) assert.equal(badDateDash.status, 400);

    const activeStu = initial.users.find(
      (u) => u.role === "student" && u.id !== stuUser.id
    )!;
    const activeStuActor = (await service.getPublicUserById(activeStu.id))!;
    const badMonthCal = await service.getStudentMonthCalendar(activeStuActor, "2026-13");
    assert.equal(badMonthCal.ok, false);
    if (!badMonthCal.ok) assert.equal(badMonthCal.status, 400);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Zod 4.6.7 patched runtime resolves cleanly without vulnerable 3.x copies and blocks oversized/malformed collections", async () => {
  const webPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "apps/web/package.json"), "utf8")
  ) as { dependencies?: Record<string, string> };
  const lockfile = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "apps/web/package-lock.json"), "utf8")
  ) as { packages?: Record<string, { version?: string }> };

  assert.match(webPkg.dependencies?.zod ?? "", /^\^?4\./);
  const zodEntries = Object.entries(lockfile.packages ?? {}).filter(
    ([k]) => k === "node_modules/zod" || k.endsWith("/node_modules/zod")
  );
  assert.ok(zodEntries.length >= 1);
  for (const [pkgPath, meta] of zodEntries) {
    assert.ok(
      meta.version && /^4\.6\.([6-9]|[1-9]\d+)/.test(meta.version),
      `Expected patched Zod >=4.6.6 at ${pkgPath}, got ${meta.version}`
    );
  }

  const { z } = await import("../apps/web/node_modules/zod/v4/index.js");
  // Match route record schema semantics + oversized key cap + prototype pollution stripping
  const statusMapSchema = z
    .record(
      z.string().min(1).max(120),
      z.enum(["pending", "present", "absent", "excused", "late"])
    )
    .refine((obj) => Object.keys(obj).length <= 1000, {
      error: "Statuses payload exceeds allowed size",
    });

  const oversizedRecord: Record<string, "present"> = {};
  for (let i = 0; i < 1001; i++) {
    oversizedRecord[`s_${i}`] = "present";
  }
  const oversizedRes = statusMapSchema.safeParse(oversizedRecord);
  assert.equal(oversizedRes.success, false);
  if (!oversizedRes.success) {
    assert.equal(oversizedRes.error.issues[0]?.message, "Statuses payload exceeds allowed size");
  }

  const protoInput = JSON.parse('{"__proto__":"present","stu-1":"absent"}');
  const protoParsed = statusMapSchema.safeParse(protoInput);
  assert.equal(protoParsed.success, true);
  if (protoParsed.success) {
    assert.equal(Object.hasOwn(protoParsed.data, "__proto__"), false);
    assert.equal(protoParsed.data["stu-1"], "absent");
  }

  // Unsafe float/integer rejected cleanly under Zod 4 .int()
  const intSchema = z.number().int().min(1).max(100_000);
  assert.equal(intSchema.safeParse(1.5).success, false);
  assert.equal(intSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success, false);
  assert.equal(intSchema.safeParse(Number.NaN).success, false);
});
