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
  formatStudentRollNumber,
  resolveInstitutionShortName,
  resolveStudentAcademicContext,
} from "../apps/web/src/features/academics/identity.ts";
import {
  computePasswordEpochTag,
  signSessionToken,
  verifySessionToken,
} from "../apps/web/src/features/auth/server/crypto.ts";
import { validateNewPassword } from "../apps/web/src/features/auth/password-policy.ts";
import {
  clearRateLimit,
  consumeRateLimit,
} from "../apps/web/src/features/auth/server/rate-limit.ts";
import {
  parseStoredThemePreference,
  resolveThemePreference,
} from "../apps/web/src/lib/theme-preference.ts";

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
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${fs.readFileSync(new URL(url), "utf8")};`,
      };
    }
    return nextLoad(url, ctx);
  },
});

const { AttendanceService } = await import(
  "../apps/web/src/server/attendance-service.ts"
);
const { JsonWorkspaceStore } = await import(
  "../apps/web/src/server/json-store.ts"
);
const { buildInitialWorkspaceState, SYNTHETIC_DEMO_PASSWORD } = await import(
  "../apps/web/src/server/fixtures/seed-data.ts"
);

test("formatStudentRollNumber and resolveStudentAcademicContext format dynamic academic identifiers cleanly", () => {
  assert.equal(formatStudentRollNumber("301", 1), "301_01");
  assert.equal(formatStudentRollNumber("301", 24), "301_24");
  assert.equal(formatStudentRollNumber("301", 123), "301_123");
  assert.equal(formatStudentRollNumber("", 7), "07");

  const demoMeta = resolveStudentAcademicContext({
    code: "CS-2026-S3",
    displayCode: "301",
    name: "B.Sc. Computer Science (Sem 3)",
    program: "B.Sc. Computer Science",
    semesterLabel: "Semester 3",
    batchLabel: "Batch of 2026",
  });
  assert.equal(demoMeta.classCode, "301");
  assert.equal(demoMeta.programmeLabel, "B.Sc. Computer Science");
  assert.equal(demoMeta.semesterLabel, "Semester 3");
  assert.equal(demoMeta.batchLabel, "Batch of 2026");

  const inferredMeta = resolveStudentAcademicContext({
    code: "PHY-2027-S3",
    name: "B.Sc Physics (1088) — Batch 2027 Sem 3",
  });
  assert.equal(inferredMeta.classCode, "1088");
  assert.equal(inferredMeta.programmeLabel, "B.Sc Physics");
  assert.equal(inferredMeta.semesterLabel, "Semester 3");
  assert.equal(inferredMeta.batchLabel, "Batch of 2027");

  assert.equal(
    resolveInstitutionShortName({
      name: "ACE Demo College",
      shortName: "ACE Demo",
    }),
    "ACE Demo",
  );
  assert.equal(
    resolveInstitutionShortName({
      name: "Sunrise Institute of Computing (SIC)",
    }),
    "SIC",
  );
  assert.equal(
    resolveInstitutionShortName({
      name: "Custom College",
      shortName: "CC",
    }),
    "CC",
  );
});

test("three-state theme preferences preserve existing values, default to system, and resolve OS changes cleanly", () => {
  assert.equal(parseStoredThemePreference(null), "system");
  assert.equal(parseStoredThemePreference(undefined), "system");
  assert.equal(parseStoredThemePreference("garbage"), "system");
  assert.equal(parseStoredThemePreference("light"), "light");
  assert.equal(parseStoredThemePreference("dark"), "dark");
  assert.equal(parseStoredThemePreference("system"), "system");

  assert.equal(resolveThemePreference("light", true), "light");
  assert.equal(resolveThemePreference("dark", false), "dark");
  assert.equal(resolveThemePreference("system", true), "dark");
  assert.equal(resolveThemePreference("system", false), "light");
});

test("password policy and sliding-window rate limiter enforce strong password and brute-force limits", () => {
  assert.equal(
    validateNewPassword({
      currentPassword: "SamplePass1",
      newPassword: "short1",
      confirmPassword: "short1",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPassword({
      currentPassword: "SamplePass1",
      newPassword: "onlyletters",
      confirmPassword: "onlyletters",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPassword({
      currentPassword: "SamplePass1",
      newPassword: "SamplePass1",
      confirmPassword: "SamplePass1",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPassword({
      currentPassword: "SamplePass1",
      newPassword: "NewPass2027!",
      confirmPassword: "Mismatch2027!",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPassword({
      currentPassword: "SamplePass1",
      newPassword: "NewPass2027!",
      confirmPassword: "NewPass2027!",
    }).ok,
    true,
  );

  clearRateLimit("test:user-rl");
  for (let i = 0; i < 3; i++) {
    assert.equal(
      consumeRateLimit("test:user-rl", {
        maxAttempts: 3,
        windowMs: 60_000,
        nowMs: 1_000_000 + i * 100,
      }).allowed,
      true,
    );
  }
  const blocked = consumeRateLimit("test:user-rl", {
    maxAttempts: 3,
    windowMs: 60_000,
    nowMs: 1_001_000,
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  clearRateLimit("test:user-rl");
});

test("AttendanceService.changePassword validates current password, rotates session tokens, and revokes pre-change cookies", async () => {
  const prevSlot = globalThis.__attendanceJsonDevSlot;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "att-pwd-test-"));
  const storePath = path.join(tmpDir, "workspace.json");

  try {
    const seeded = buildInitialWorkspaceState();
    fs.writeFileSync(storePath, JSON.stringify(seeded, null, 2));

    const svc = new AttendanceService({
      jsonStore: new JsonWorkspaceStore({ filePath: storePath }),
    });
    const stu1 = seeded.students.find((s) => s.rollNo === 1)!;
    const authRes = await svc.authenticate(
      stu1.loginIdentifier,
      SYNTHETIC_DEMO_PASSWORD,
    );
    assert.equal(authRes.ok, true);
    if (!authRes.ok) return;

    const actor = authRes.data;
    const oldToken = await svc.issueSessionTokenForUser(actor.id);
    assert.ok(oldToken);
    const oldParsed = verifySessionToken(oldToken);
    assert.ok(oldParsed?.pwTag);

    // Confirm old token authorizes before password change
    assert.notEqual(
      await svc.getPublicUserById(oldParsed.userId, {
        pwTag: oldParsed.pwTag,
        expMs: oldParsed.expMs,
      }),
      null,
    );

    // Wrong current password rejected cleanly
    const badRes = await svc.changePassword(actor, {
      currentPassword: "WrongPassword9",
      newPassword: "StrongNewPass9",
      confirmPassword: "StrongNewPass9",
    });
    assert.equal(badRes.ok, false);
    if (!badRes.ok) assert.equal(badRes.status, 400);

    // Valid password change succeeds and rotates pwTag
    const goodRes = await svc.changePassword(actor, {
      currentPassword: SYNTHETIC_DEMO_PASSWORD,
      newPassword: "StrongNewPass9",
      confirmPassword: "StrongNewPass9",
    });
    assert.equal(goodRes.ok, true);
    if (!goodRes.ok) return;

    const newParsed = verifySessionToken(goodRes.data.sessionToken);
    assert.ok(newParsed?.pwTag);
    assert.notEqual(newParsed.pwTag, oldParsed.pwTag);

    // Pre-change cookie MUST now be rejected
    assert.equal(
      await svc.getPublicUserById(oldParsed.userId, {
        pwTag: oldParsed.pwTag,
        expMs: oldParsed.expMs,
      }),
      null,
    );

    // Legacy token issued prior to pwTag rollout must also be revoked by audit timestamp
    const legacyToken = signSessionToken(actor.id, actor.institutionId);
    const legacyParsed = verifySessionToken(legacyToken)!;
    assert.equal(
      await svc.getPublicUserById(legacyParsed.userId, {
        expMs: legacyParsed.expMs - 5_000, // simulate issued before password change
      }),
      null,
    );

    // Rotated cookie authorizes cleanly & new password authenticates cleanly while old password fails
    assert.notEqual(
      await svc.getPublicUserById(newParsed.userId, {
        pwTag: newParsed.pwTag,
        expMs: newParsed.expMs,
      }),
      null,
    );
    assert.equal(
      (await svc.authenticate(stu1.loginIdentifier, SYNTHETIC_DEMO_PASSWORD)).ok,
      false,
    );
    assert.equal(
      (await svc.authenticate(stu1.loginIdentifier, "StrongNewPass9")).ok,
      true,
    );

    // Confirm audit event logs operation without exposing plaintext password
    const persisted = JSON.parse(fs.readFileSync(storePath, "utf8"));
    const audit = persisted.auditEvents.find(
      (e: { operation: string }) => e.operation === "auth.password_changed",
    );
    assert.ok(audit);
    assert.equal(
      JSON.stringify(audit).includes("StrongNewPass9"),
      false,
    );
    assert.equal(computePasswordEpochTag("hash").length, 16);
  } finally {
    globalThis.__attendanceJsonDevSlot = prevSlot;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
