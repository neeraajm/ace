// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { authRateLimits } from "@/db/schema";
import { resolveRuntimeSecurityProfile } from "@/db/storage-mode";
import { computeRateLimitBucketKey } from "./client-ip";
import {
  clearRateLimit,
  consumeRateLimit,
  RateLimiterUnavailableError,
  resolveLoginRateLimitPolicy,
} from "./rate-limit";

interface PgBucketSpec {
  bucketKey: string;
  scope: string;
  maxAttempts: number;
  windowMs: number;
  cooldownSeconds: number;
}

/**
 * Atomically acquires multiple rate-limit buckets in a single PostgreSQL round-trip via
 * INSERT ... ON CONFLICT DO UPDATE, preventing burst concurrency bypasses and minimizing latency.
 */
export async function consumePgRateLimitBuckets(
  specs: readonly PgBucketSpec[],
  nowMs: number = Date.now()
): Promise<
  Array<{
    bucketKey: string;
    scope: string;
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  }>
> {
  if (specs.length === 0) return [];
  const db = getDb();
  if (!db) {
    throw new RateLimiterUnavailableError(
      "PostgreSQL rate limiter has no active DB handle"
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const payload = JSON.stringify(
    specs.map((s) => ({
      bucket_key: s.bucketKey,
      scope: s.scope,
      max_attempts: s.maxAttempts,
      window_cutoff: new Date(nowMs - s.windowMs).toISOString(),
      block_until: new Date(nowMs + s.cooldownSeconds * 1000).toISOString(),
    }))
  );

  const rows = await db.execute(sql`
    WITH input_specs AS (
      SELECT *
      FROM jsonb_to_recordset(${payload}::jsonb) AS s(
        bucket_key text,
        scope text,
        max_attempts int,
        window_cutoff timestamptz,
        block_until timestamptz
      )
      ORDER BY s.bucket_key ASC
    ),
    upserted AS (
      INSERT INTO auth_rate_limits (
        bucket_key,
        scope,
        attempt_count,
        window_start,
        blocked_until,
        updated_at
      )
      SELECT
        i.bucket_key,
        i.scope,
        1,
        ${nowIso}::timestamptz,
        NULL,
        ${nowIso}::timestamptz
      FROM input_specs i
      ON CONFLICT (bucket_key) DO UPDATE SET
        attempt_count = CASE
          WHEN auth_rate_limits.blocked_until IS NOT NULL
            AND auth_rate_limits.blocked_until > ${nowIso}::timestamptz
            THEN auth_rate_limits.attempt_count
          WHEN auth_rate_limits.window_start <= (SELECT window_cutoff FROM input_specs WHERE bucket_key = auth_rate_limits.bucket_key)
            OR (auth_rate_limits.blocked_until IS NOT NULL AND auth_rate_limits.blocked_until <= ${nowIso}::timestamptz)
            THEN 1
          ELSE auth_rate_limits.attempt_count + 1
        END,
        window_start = CASE
          WHEN auth_rate_limits.blocked_until IS NOT NULL
            AND auth_rate_limits.blocked_until > ${nowIso}::timestamptz
            THEN auth_rate_limits.window_start
          WHEN auth_rate_limits.window_start <= (SELECT window_cutoff FROM input_specs WHERE bucket_key = auth_rate_limits.bucket_key)
            OR (auth_rate_limits.blocked_until IS NOT NULL AND auth_rate_limits.blocked_until <= ${nowIso}::timestamptz)
            THEN ${nowIso}::timestamptz
          ELSE auth_rate_limits.window_start
        END,
        blocked_until = CASE
          WHEN auth_rate_limits.blocked_until IS NOT NULL
            AND auth_rate_limits.blocked_until > ${nowIso}::timestamptz
            THEN auth_rate_limits.blocked_until
          WHEN (
            CASE
              WHEN auth_rate_limits.window_start <= (SELECT window_cutoff FROM input_specs WHERE bucket_key = auth_rate_limits.bucket_key)
                OR (auth_rate_limits.blocked_until IS NOT NULL AND auth_rate_limits.blocked_until <= ${nowIso}::timestamptz)
                THEN 1
              ELSE auth_rate_limits.attempt_count + 1
            END
          ) > (SELECT max_attempts FROM input_specs WHERE bucket_key = auth_rate_limits.bucket_key)
            THEN (SELECT block_until FROM input_specs WHERE bucket_key = auth_rate_limits.bucket_key)
          ELSE NULL
        END,
        updated_at = ${nowIso}::timestamptz
      RETURNING bucket_key, scope, attempt_count, blocked_until
    )
    SELECT
      u.bucket_key,
      u.scope,
      u.attempt_count,
      u.blocked_until,
      i.max_attempts
    FROM upserted u
    INNER JOIN input_specs i ON i.bucket_key = u.bucket_key
  `);

  return (
    rows as unknown as Array<{
      bucket_key: string;
      scope: string;
      attempt_count: number;
      blocked_until: Date | string | null;
      max_attempts: number;
    }>
  ).map((r) => {
    const blockedRaw = r.blocked_until ? new Date(r.blocked_until) : null;
    if (blockedRaw && blockedRaw.getTime() > nowMs) {
      return {
        bucketKey: r.bucket_key,
        scope: r.scope,
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((blockedRaw.getTime() - nowMs) / 1000)
        ),
      };
    }
    return {
      bucketKey: r.bucket_key,
      scope: r.scope,
      allowed: true,
      remaining: Math.max(0, Number(r.max_attempts) - Number(r.attempt_count)),
      retryAfterSeconds: 0,
    };
  });
}

export async function pruneExpiredPgRateLimits(
  nowMs: number = Date.now(),
  retentionMs: number = 24 * 60 * 60 * 1000
): Promise<number> {
  const db = getDb();
  if (!db) return 0;
  const staleCutoffIso = new Date(nowMs - retentionMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const deleted = await db.execute(sql`
    WITH stale AS (
      SELECT bucket_key
      FROM auth_rate_limits
      WHERE updated_at < ${staleCutoffIso}::timestamptz
        AND (blocked_until IS NULL OR blocked_until <= ${nowIso}::timestamptz)
      LIMIT 200
    )
    DELETE FROM auth_rate_limits
    WHERE bucket_key IN (SELECT bucket_key FROM stale)
    RETURNING bucket_key
  `);
  return deleted.length;
}

export interface LoginRateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  accountBucketKey: string;
  ipAccountBucketKey: string | null;
  ipBucketKey: string | null;
  newlyBlockedScope: "ip_account" | "account" | "ip" | null;
}

export async function acquireLoginRateLimits(params: {
  loginIdentifier: string;
  trustedClientIp: string | null;
  usePostgres: boolean;
  nowMs?: number;
}): Promise<LoginRateLimitResult> {
  const policy = resolveLoginRateLimitPolicy();
  const normLogin = params.loginIdentifier.trim().toLowerCase();
  const nowMs = params.nowMs ?? Date.now();

  const accountBucketKey = computeRateLimitBucketKey("login_acct", normLogin);
  const ipAccountBucketKey = params.trustedClientIp
    ? computeRateLimitBucketKey(
        "login_ip_acct",
        `${params.trustedClientIp}|${normLogin}`
      )
    : null;
  const ipBucketKey = params.trustedClientIp
    ? computeRateLimitBucketKey("login_ip", params.trustedClientIp)
    : null;

  if (!params.usePostgres) {
    const acctRes = consumeRateLimit(accountBucketKey, {
      maxAttempts: policy.maxAttemptsPerAccount,
      windowMs: policy.windowMs,
      nowMs,
    });
    const ipAcctRes = ipAccountBucketKey
      ? consumeRateLimit(ipAccountBucketKey, {
          maxAttempts: policy.maxAttemptsPerIpAccount,
          windowMs: policy.windowMs,
          nowMs,
        })
      : { allowed: true, remaining: policy.maxAttemptsPerIpAccount, retryAfterSeconds: 0 };
    const ipRes = ipBucketKey
      ? consumeRateLimit(ipBucketKey, {
          maxAttempts: policy.maxAttemptsPerIp,
          windowMs: policy.windowMs,
          nowMs,
        })
      : { allowed: true, remaining: policy.maxAttemptsPerIp, retryAfterSeconds: 0 };

    const retryAfterSeconds = Math.max(
      acctRes.retryAfterSeconds,
      ipAcctRes.retryAfterSeconds,
      ipRes.retryAfterSeconds
    );
    return {
      allowed: acctRes.allowed && ipAcctRes.allowed && ipRes.allowed,
      retryAfterSeconds,
      accountBucketKey,
      ipAccountBucketKey,
      ipBucketKey,
      newlyBlockedScope: !ipAcctRes.allowed
        ? "ip_account"
        : !acctRes.allowed
          ? "account"
          : !ipRes.allowed
            ? "ip"
            : null,
    };
  }

  try {
    const specs: PgBucketSpec[] = [
      {
        bucketKey: accountBucketKey,
        scope: "login_acct",
        maxAttempts: policy.maxAttemptsPerAccount,
        windowMs: policy.windowMs,
        cooldownSeconds: policy.cooldownSeconds,
      },
    ];
    if (ipAccountBucketKey) {
      specs.push({
        bucketKey: ipAccountBucketKey,
        scope: "login_ip_acct",
        maxAttempts: policy.maxAttemptsPerIpAccount,
        windowMs: policy.windowMs,
        cooldownSeconds: policy.cooldownSeconds,
      });
    }
    if (ipBucketKey) {
      specs.push({
        bucketKey: ipBucketKey,
        scope: "login_ip",
        maxAttempts: policy.maxAttemptsPerIp,
        windowMs: policy.windowMs,
        cooldownSeconds: policy.cooldownSeconds,
      });
    }

    const results = await consumePgRateLimitBuckets(specs, nowMs);
    if (nowMs % 29 === 0) {
      void pruneExpiredPgRateLimits(nowMs).catch(() => 0);
    }

    const blocked = results.filter((r) => !r.allowed);
    if (blocked.length > 0) {
      const topScope = blocked[0].scope;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(...blocked.map((b) => b.retryAfterSeconds)),
        accountBucketKey,
        ipAccountBucketKey,
        ipBucketKey,
        newlyBlockedScope:
          topScope === "login_ip_acct"
            ? "ip_account"
            : topScope === "login_acct"
              ? "account"
              : "ip",
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      accountBucketKey,
      ipAccountBucketKey,
      ipBucketKey,
      newlyBlockedScope: null,
    };
  } catch (err) {
    const profile = resolveRuntimeSecurityProfile();
    if (profile.failClosedRateLimiter) {
      throw new RateLimiterUnavailableError(
        err instanceof Error ? err.message : "Rate limiter failure"
      );
    }
    throw err;
  }
}

export async function releaseLoginRateLimitsOnSuccess(params: {
  rateLimit: LoginRateLimitResult;
  usePostgres: boolean;
}): Promise<void> {
  if (!params.usePostgres) {
    clearRateLimit(params.rateLimit.accountBucketKey);
    if (params.rateLimit.ipAccountBucketKey) {
      clearRateLimit(params.rateLimit.ipAccountBucketKey);
    }
    return;
  }

  const db = getDb();
  if (!db) return;

  const deleteKeys = [
    params.rateLimit.accountBucketKey,
    params.rateLimit.ipAccountBucketKey,
  ].filter((k): k is string => Boolean(k));

  if (deleteKeys.length > 0) {
    await db
      .delete(authRateLimits)
      .where(inArray(authRateLimits.bucketKey, deleteKeys));
  }

  if (params.rateLimit.ipBucketKey) {
    await db
      .update(authRateLimits)
      .set({
        attemptCount: sql`GREATEST(0, ${authRateLimits.attemptCount} - 1)`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(authRateLimits.bucketKey, params.rateLimit.ipBucketKey),
          gt(authRateLimits.attemptCount, 0)
        )
      );
  }
}

export async function acquirePasswordChangeRateLimits(params: {
  userId: string;
  trustedClientIp: string | null;
  usePostgres: boolean;
  nowMs?: number;
}): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const windowMs = 15 * 60 * 1000;
  const cooldownSeconds = 15 * 60;
  const nowMs = params.nowMs ?? Date.now();
  const userKey = computeRateLimitBucketKey("pw_user", params.userId);
  const ipKey = params.trustedClientIp
    ? computeRateLimitBucketKey("pw_ip", params.trustedClientIp)
    : null;

  if (!params.usePostgres) {
    const uRes = consumeRateLimit(userKey, { maxAttempts: 8, windowMs, nowMs });
    const ipRes = ipKey
      ? consumeRateLimit(ipKey, { maxAttempts: 20, windowMs, nowMs })
      : { allowed: true, remaining: 20, retryAfterSeconds: 0 };
    return {
      allowed: uRes.allowed && ipRes.allowed,
      retryAfterSeconds: Math.max(uRes.retryAfterSeconds, ipRes.retryAfterSeconds),
    };
  }

  try {
    const specs: PgBucketSpec[] = [
      {
        bucketKey: userKey,
        scope: "pw_user",
        maxAttempts: 8,
        windowMs,
        cooldownSeconds,
      },
    ];
    if (ipKey) {
      specs.push({
        bucketKey: ipKey,
        scope: "pw_ip",
        maxAttempts: 20,
        windowMs,
        cooldownSeconds,
      });
    }
    const results = await consumePgRateLimitBuckets(specs, nowMs);
    const blocked = results.filter((r) => !r.allowed);
    return {
      allowed: blocked.length === 0,
      retryAfterSeconds:
        blocked.length > 0
          ? Math.max(...blocked.map((b) => b.retryAfterSeconds))
          : 0,
    };
  } catch (err) {
    const profile = resolveRuntimeSecurityProfile();
    if (profile.failClosedRateLimiter) {
      throw new RateLimiterUnavailableError(
        err instanceof Error ? err.message : "Password change limiter unavailable"
      );
    }
    throw err;
  }
}
