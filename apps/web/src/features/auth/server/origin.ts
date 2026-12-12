// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { resolveTrustedProxyMode } from "./client-ip";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "*" || trimmed.toLowerCase() === "null") {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

export function resolveAllowedOriginsForRequest(params: {
  headers: Headers;
  nextUrlOrigin?: string | null;
  env?: Record<string, string | undefined>;
}): Set<string> {
  const env = params.env ?? process.env;
  const allowed = new Set<string>();

  const rawConfigured = env.ACE_TRUSTED_ORIGINS ?? "";
  for (const part of rawConfigured.split(",")) {
    const norm = normalizeOrigin(part);
    if (norm) allowed.add(norm);
  }

  const proxyMode = resolveTrustedProxyMode(env);
  const protoHeader =
    proxyMode !== "none" ? params.headers.get("x-forwarded-proto") : null;
  const rawHost =
    (proxyMode !== "none" ? params.headers.get("x-forwarded-host") : null) ??
    params.headers.get("host");

  if (rawHost) {
    const cleanHost = rawHost.split(",")[0].trim();
    if (cleanHost && !/[\s/@\\]/.test(cleanHost)) {
      const proto =
        protoHeader?.split(",")[0].trim().toLowerCase() === "https" ||
        params.nextUrlOrigin?.startsWith("https://")
          ? "https"
          : "http";
      const derived = normalizeOrigin(`${proto}://${cleanHost}`);
      if (derived) allowed.add(derived);
    }
  }

  const normalizedNextUrl = normalizeOrigin(params.nextUrlOrigin);
  if (normalizedNextUrl) {
    allowed.add(normalizedNextUrl);
  }

  return allowed;
}

export function verifySameOriginMutationRequest(params: {
  method: string;
  headers: Headers;
  nextUrlOrigin?: string | null;
  env?: Record<string, string | undefined>;
  requireJsonContentType?: boolean;
}): { ok: true } | { ok: false; status: number; error: string } {
  const method = params.method.toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return { ok: true };
  }

  const secFetchSite = params.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return {
      ok: false,
      status: 403,
      error: "Cross-site state-changing requests are not permitted.",
    };
  }

  const allowedOrigins = resolveAllowedOriginsForRequest({
    headers: params.headers,
    nextUrlOrigin: params.nextUrlOrigin,
    env: params.env,
  });

  const originHeader = params.headers.get("origin");
  if (originHeader !== null) {
    const normalizedOrigin = normalizeOrigin(originHeader);
    if (!normalizedOrigin || !allowedOrigins.has(normalizedOrigin)) {
      return {
        ok: false,
        status: 403,
        error: "Untrusted request origin.",
      };
    }
  } else {
    const refererHeader = params.headers.get("referer");
    if (refererHeader !== null) {
      const normalizedReferer = normalizeOrigin(refererHeader);
      if (!normalizedReferer || !allowedOrigins.has(normalizedReferer)) {
        return {
          ok: false,
          status: 403,
          error: "Untrusted request referer.",
        };
      }
    } else if (secFetchSite === "same-site") {
      // Same-site subdomain without explicit Origin/trusted-origin allowlist is rejected cleanly.
      return {
        ok: false,
        status: 403,
        error: "Cross-subdomain requests without explicit origin are not permitted.",
      };
    }
  }

  if (params.requireJsonContentType) {
    const ct = params.headers.get("content-type")?.toLowerCase() ?? "";
    if (!ct.includes("application/json")) {
      return {
        ok: false,
        status: 415,
        error: "Expected application/json content type.",
      };
    }
  }

  return { ok: true };
}

/**
 * Safely reads a JSON request body up to `maxBytes` prior to JSON.parse and Zod validation,
 * preventing memory amplification and oversized credential/collection DoS vectors.
 */
export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number = 16 * 1024
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413 | 415; error: string }
> {
  const ct = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (ct && !ct.includes("application/json")) {
    return {
      ok: false,
      status: 415,
      error: "Content-Type must be application/json.",
    };
  }

  const contentLengthRaw = request.headers.get("content-length");
  if (contentLengthRaw) {
    const len = Number(contentLengthRaw);
    if (Number.isFinite(len) && len > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds maximum allowed size.",
      };
    }
  }

  // Content-Length may be absent (chunked transfer) or inaccurate. Bound bytes
  // as they arrive, before buffering or decoding the complete request.
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        byteLength += value.byteLength;
        if (byteLength > maxBytes) {
          // Do not wait on a potentially uncooperative sender to finish.
          void reader.cancel().catch(() => undefined);
          return {
            ok: false,
            status: 413,
            error: "Request body exceeds maximum allowed size.",
          };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, error: "Unable to read request body." };
    } finally {
      reader.releaseLock();
    }
  }
  const text = Buffer.concat(chunks, byteLength).toString("utf8");
  if (!text.trim()) {
    return { ok: false, status: 400, error: "Request body must not be empty." };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "Malformed JSON request body." };
  }
}
