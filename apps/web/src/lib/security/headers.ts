// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export interface SecurityHeaderOptions {
  nonce?: string;
  isDevelopment?: boolean;
  isHttps?: boolean;
  isSensitiveRoute?: boolean;
}

/**
 * Builds strict Content-Security-Policy and hardening headers aligned with ACE's
 * self-hosted fonts, monochrome inline styles, SVG assets, and Next.js App Router runtime.
 *
 * Intentional allowances:
 * - `style-src 'self' 'unsafe-inline'`: required by React dynamic inline style attributes
 *   (e.g., timeline/chart geometry and Sonner toast positioning); no external stylesheets are loaded.
 * - `script-src`: avoids `unsafe-eval` and unrestricted external hosts in production builds;
 *   uses per-request nonces with `'strict-dynamic'` when a nonce is supplied, or `'self'` + exact SHA-256 hashes.
 */
export function buildContentSecurityPolicy(options: {
  nonce?: string;
  scriptHashes?: readonly string[];
  isDevelopment?: boolean;
  isHttps?: boolean;
} = {}): string {
  const isDev = Boolean(options.isDevelopment);
  const hashTokens = (options.scriptHashes ?? []).map((h) => `'${h}'`).join(" ");

  let scriptSrc: string;
  if (isDev) {
    scriptSrc = [
      "'self'",
      options.nonce ? `'nonce-${options.nonce}'` : "",
      hashTokens,
      "'unsafe-inline'",
      "'unsafe-eval'",
    ]
      .filter(Boolean)
      .join(" ");
  } else if (options.nonce) {
    scriptSrc = `'self' 'nonce-${options.nonce}' 'strict-dynamic'`;
  } else {
    // Fallback static CSP still excludes 'unsafe-eval' and external origins.
    scriptSrc = ["'self'", hashTokens].filter(Boolean).join(" ");
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(options.isHttps && !isDev ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

export function buildBaselineSecurityHeaders(
  options: SecurityHeaderOptions = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };

  if (options.isHttps && !options.isDevelopment) {
    headers["Strict-Transport-Security"] =
      "max-age=31536000; includeSubDomains";
  }

  if (options.isSensitiveRoute) {
    headers["Cache-Control"] =
      "no-store, no-cache, must-revalidate, private";
    headers["Pragma"] = "no-cache";
    headers["Vary"] = "Cookie";
  }

  return headers;
}
