// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import crypto from "node:crypto";
import net from "node:net";

export type TrustedProxyMode = "none" | "vercel" | "reverse_proxy";

export interface ExtractedClientIp {
  ip: string | null;
  trusted: boolean;
  mode: TrustedProxyMode;
}

function normalizeCandidateIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (!cleaned) return null;
  // Strip IPv4 port suffix if reverse proxy forwarded "1.2.3.4:12345"
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.split(":")[0];
  } else if (cleaned.startsWith("[") && cleaned.includes("]")) {
    cleaned = cleaned.slice(1, cleaned.indexOf("]"));
  }
  if (cleaned.startsWith("::ffff:")) {
    cleaned = cleaned.slice("::ffff:".length);
  }
  return net.isIP(cleaned) !== 0 ? cleaned : null;
}

export function resolveTrustedProxyMode(
  env: Record<string, string | undefined> = process.env
): TrustedProxyMode {
  const configured = env.ACE_TRUSTED_PROXY_MODE?.trim().toLowerCase() ?? "";
  if (configured === "none" || configured === "vercel" || configured === "reverse_proxy") {
    return configured;
  }
  if (configured !== "") {
    throw new Error(
      `Invalid ACE_TRUSTED_PROXY_MODE="${env.ACE_TRUSTED_PROXY_MODE}". Expected "none", "vercel", or "reverse_proxy".`
    );
  }
  if (env.VERCEL === "1") {
    return "vercel";
  }
  return "none";
}

/**
 * Extracts client IP strictly from platform-verified or explicit right-to-left proxy hops.
 * Never trusts user-spoofable leftmost X-Forwarded-For entries when unconfigured.
 */
export function extractTrustedClientIp(params: {
  headers: Headers;
  directIp?: string | null;
  env?: Record<string, string | undefined>;
}): ExtractedClientIp {
  const env = params.env ?? process.env;
  const mode = resolveTrustedProxyMode(env);

  if (mode === "vercel") {
    const vercelForwarded = params.headers.get("x-vercel-forwarded-for");
    if (vercelForwarded) {
      const parts = vercelForwarded
        .split(",")
        .map((p) => normalizeCandidateIp(p))
        .filter((p): p is string => Boolean(p));
      const candidate = parts.at(-1);
      if (candidate) {
        return { ip: candidate, trusted: true, mode };
      }
    }
    const realIp = normalizeCandidateIp(params.headers.get("x-real-ip"));
    if (realIp) {
      return { ip: realIp, trusted: true, mode };
    }
    return { ip: null, trusted: false, mode };
  }

  if (mode === "reverse_proxy") {
    const rawHops = Number(env.ACE_TRUSTED_PROXY_HOPS ?? "1");
    const hops =
      Number.isInteger(rawHops) && rawHops >= 1 && rawHops <= 10 ? rawHops : 1;
    const xff = params.headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff
        .split(",")
        .map((p) => normalizeCandidateIp(p))
        .filter((p): p is string => Boolean(p));
      if (parts.length > 0) {
        const idx = Math.max(0, parts.length - hops);
        const picked = parts[idx];
        if (picked) {
          return { ip: picked, trusted: true, mode };
        }
      }
    }
    const realIp = normalizeCandidateIp(params.headers.get("x-real-ip"));
    if (realIp) {
      return { ip: realIp, trusted: true, mode };
    }
    const socketIp = normalizeCandidateIp(params.directIp);
    return socketIp
      ? { ip: socketIp, trusted: true, mode }
      : { ip: null, trusted: false, mode };
  }

  // Direct / untrusted mode: ignore arbitrary forwarding headers so attackers cannot spoof IPs.
  const socketIp = normalizeCandidateIp(params.directIp);
  return socketIp
    ? { ip: socketIp, trusted: true, mode }
    : { ip: null, trusted: false, mode };
}

function getRateLimitHmacSecret(
  env: Record<string, string | undefined> = process.env
): Buffer {
  const secret =
    env.AUTH_RATE_LIMIT_SECRET?.trim() ||
    env.AUTH_SESSION_SECRET?.trim() ||
    "dev-attendance-rate-limit-hmac-key";
  return Buffer.from(secret, "utf8");
}

/**
 * Produces a keyed pseudonymous digest for rate-limit storage so raw IPs and raw
 * probed login identifiers are not persisted directly in database tables.
 */
export function computeRateLimitBucketKey(
  scope: string,
  identifier: string,
  env: Record<string, string | undefined> = process.env
): string {
  const digest = crypto
    .createHmac("sha256", getRateLimitHmacSecret(env))
    .update(`${scope}\u0000${identifier}`)
    .digest("hex");
  return `${scope}:${digest}`;
}
