// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

interface RateBucket {
  timestamps: number[];
}

declare global {
  var __attendanceRateBuckets: Map<string, RateBucket> | undefined;
}

function getBucketMap(): Map<string, RateBucket> {
  if (!globalThis.__attendanceRateBuckets) {
    globalThis.__attendanceRateBuckets = new Map();
  }
  return globalThis.__attendanceRateBuckets;
}

export interface RateLimitPolicyConfig {
  windowMs: number;
  cooldownSeconds: number;
  maxAttemptsPerIpAccount: number;
  maxAttemptsPerAccount: number;
  maxAttemptsPerIp: number;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!raw?.trim()) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export function resolveLoginRateLimitPolicy(
  env: Record<string, string | undefined> = process.env
): RateLimitPolicyConfig {
  const windowMinutes = parsePositiveInt(env.ACE_LOGIN_WINDOW_MINUTES, 15, 1, 120);
  const cooldownSeconds = parsePositiveInt(
    env.ACE_LOGIN_COOLDOWN_SECONDS,
    300,
    10,
    3600
  );
  return {
    windowMs: windowMinutes * 60 * 1000,
    cooldownSeconds,
    maxAttemptsPerIpAccount: parsePositiveInt(
      env.ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT,
      6,
      2,
      100
    ),
    maxAttemptsPerAccount: parsePositiveInt(
      env.ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT,
      12,
      3,
      200
    ),
    maxAttemptsPerIp: parsePositiveInt(
      env.ACE_LOGIN_MAX_ATTEMPTS_IP,
      60,
      5,
      1000
    ),
  };
}

/**
 * In-memory sliding-window rate limiter used for zero-DB JSON dev mode and pure unit checks.
 */
export function consumeRateLimit(
  key: string,
  options: { maxAttempts?: number; windowMs?: number; nowMs?: number } = {}
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const maxAttempts = options.maxAttempts ?? 6;
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const nowMs = options.nowMs ?? Date.now();
  const cutoff = nowMs - windowMs;

  const map = getBucketMap();
  if (map.size > 500) {
    for (const [k, b] of map.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        map.delete(k);
      }
    }
  }

  const bucket = map.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxAttempts) {
    const oldestInWindow = bucket.timestamps[0] ?? nowMs;
    const retryMs = Math.max(1000, oldestInWindow + windowMs - nowMs);
    map.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryMs / 1000),
    };
  }

  bucket.timestamps.push(nowMs);
  map.set(key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function clearRateLimit(key?: string): void {
  const map = getBucketMap();
  if (key) {
    map.delete(key);
  } else {
    map.clear();
  }
}

export class RateLimiterUnavailableError extends Error {
  constructor(message = "Rate limit backend unavailable") {
    super(message);
    this.name = "RateLimiterUnavailableError";
  }
}
