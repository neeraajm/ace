// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import crypto from "node:crypto";

export const SESSION_COOKIE_NAME = "att_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionTokenPayload {
  userId: string;
  institutionId: string;
  expMs: number;
  pwTag?: string;
  jti?: string;
}

const KNOWN_WEAK_SECRET_LITERALS = new Set([
  "dev-only-change-before-pilot",
  "dev-attendance-session-secret-change-me",
  "replace-with-32-plus-byte-random-hex-secret",
  "changeme",
  "secret",
  "password",
]);

function isPublicSecretMode(env: Record<string, string | undefined> = process.env): boolean {
  const appEnv = env.ACE_APP_ENV?.trim().toLowerCase() ?? "";
  const dbEnv = env.ACE_DB_ENV?.trim().toLowerCase() ?? "";
  const pocFlag = env.ATTENDANCE_POC_MODE?.trim().toLowerCase();
  return (
    appEnv === "production" ||
    appEnv === "preview" ||
    dbEnv === "production" ||
    pocFlag === "false" ||
    (env.VERCEL === "1" && pocFlag !== "true")
  );
}

function getSessionSecret(): Buffer {
  const configured = process.env.AUTH_SESSION_SECRET?.trim() ?? "";
  const requireStrong = isPublicSecretMode(process.env);
  if (requireStrong) {
    if (!configured || KNOWN_WEAK_SECRET_LITERALS.has(configured.toLowerCase()) || configured.length < 32 || new Set(configured).size < 8) {
      throw new Error(
        "AUTH_SESSION_SECRET must be set to a strong non-placeholder secret (minimum 32 chars) in preview/production mode"
      );
    }
    return Buffer.from(configured, "utf8");
  }
  if (configured.length >= 16) {
    return Buffer.from(configured, "utf8");
  }
  return Buffer.from("dev-attendance-session-secret-change-me", "utf8");
}

/**
 * Hashes a password using Argon2id (Node 24+/25+ native crypto.argon2Sync)
 * with scrypt fallback if executed on a runtime without argon2Sync.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const argon2Sync = (crypto as unknown as {
    argon2Sync?: (
      alg: string,
      opts: { message: string; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number }
    ) => Buffer;
  }).argon2Sync;

  if (typeof argon2Sync === "function") {
    const derived = argon2Sync("argon2id", {
      message: password,
      nonce: salt,
      parallelism: 1,
      tagLength: 32,
      memory: 19456,
      passes: 2,
    });
    return `argon2id$19456$2$1$${salt.toString("base64url")}$${derived.toString("base64url")}`;
  }

  const derived = crypto.scryptSync(password, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${derived.toString("base64url")}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (password.length === 0 || password.length > 256) {
    return false;
  }
  const parts = storedHash.split("$");
  if (parts[0] === "argon2id" && parts.length === 6) {
    const memory = Number(parts[1]);
    const passes = Number(parts[2]);
    const parallelism = Number(parts[3]);
    if (
      !Number.isInteger(memory) ||
      memory < 4096 ||
      memory > 131072 ||
      !Number.isInteger(passes) ||
      passes < 1 ||
      passes > 20 ||
      !Number.isInteger(parallelism) ||
      parallelism < 1 ||
      parallelism > 8
    ) {
      return false;
    }
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length < 8 || expected.length < 16 || expected.length > 64) {
      return false;
    }
    const argon2Sync = (crypto as unknown as {
      argon2Sync?: (
        alg: string,
        opts: { message: string; nonce: Buffer; parallelism: number; tagLength: number; memory: number; passes: number }
      ) => Buffer;
    }).argon2Sync;
    if (typeof argon2Sync !== "function") return false;
    const actual = argon2Sync("argon2id", {
      message: password,
      nonce: salt,
      parallelism,
      tagLength: expected.length,
      memory,
      passes,
    });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }

  if (parts[0] === "scrypt" && parts.length === 3) {
    const salt = Buffer.from(parts[1], "base64url");
    const expected = Buffer.from(parts[2], "base64url");
    if (salt.length < 8 || expected.length < 16 || expected.length > 64) {
      return false;
    }
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }

  return false;
}

let cachedDummyPasswordHash: string | null = null;

/**
 * Executes a constant-work password verification for unknown accounts so login error timing
 * does not trivially leak whether a login identifier exists.
 */
export function verifyDummyPassword(password: string): void {
  if (!cachedDummyPasswordHash) {
    cachedDummyPasswordHash = hashPassword("AceDummyVerificationBaseline#2026");
  }
  verifyPassword(password.slice(0, 256) || "x", cachedDummyPasswordHash);
}

export function hashSessionTokenDigest(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Derives a keyed HMAC fingerprint of a user's stored password hash so session
 * cookies can be invalidated cleanly upon password change without storing hashes.
 */
export function computePasswordEpochTag(passwordHash: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`pw:${passwordHash}`)
    .digest("base64url")
    .slice(0, 16);
}

export function signSessionToken(
  userId: string,
  institutionId: string,
  ttlMs: number = SESSION_TTL_MS,
  pwTag?: string,
  jti?: string
): string {
  const payload: SessionTokenPayload = {
    userId,
    institutionId,
    expMs: Date.now() + ttlMs,
    ...(pwTag ? { pwTag } : {}),
    ...(jti ? { jti } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionTokenPayload | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  if (!encoded || !sigStr) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest();
  const actualSig = Buffer.from(sigStr, "base64url");
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionTokenPayload;
    if (!payload.userId || !payload.institutionId || typeof payload.expMs !== "number") {
      return null;
    }
    if (Date.now() > payload.expMs) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(
  nextUrlProtocol: string,
  headers: Headers,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (nextUrlProtocol === "https:") {
    return true;
  }
  const configuredMode = env.ACE_TRUSTED_PROXY_MODE?.trim().toLowerCase() ?? "";
  const proxyTrusted =
    configuredMode === "vercel" ||
    configuredMode === "reverse_proxy" ||
    (configuredMode === "" && env.VERCEL === "1");
  if (proxyTrusted) {
    const proto = headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
    if (proto === "https") {
      return true;
    }
  }
  return false;
}

export function deterministicUuid(seed: string): string {
  const hex = crypto.createHash("sha256").update(seed).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

