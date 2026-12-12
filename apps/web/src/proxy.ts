// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import { shouldUseSecureCookie } from "@/features/auth/server/crypto";
import { verifySameOriginMutationRequest } from "@/features/auth/server/origin";
import {
  buildBaselineSecurityHeaders,
  buildContentSecurityPolicy,
} from "@/lib/security/headers";

const SENSITIVE_HTML_PREFIXES = ["/login", "/student", "/teach", "/class-teacher"];

function isSensitiveHtmlPath(pathname: string): boolean {
  return SENSITIVE_HTML_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isDev = process.env.NODE_ENV !== "production";
  const isHttps = shouldUseSecureCookie(request.nextUrl.protocol, request.headers);

  // API endpoints: enforce same-origin CSRF / Fetch Metadata checks + no-store headers
  if (pathname.startsWith("/api/v1/")) {
    const isLogout = pathname === "/api/v1/auth/logout";
    const hasBodyHeader =
      Number(request.headers.get("content-length") ?? "0") > 0;
    const originCheck = verifySameOriginMutationRequest({
      method: request.method,
      headers: request.headers,
      nextUrlOrigin: request.nextUrl.origin,
      requireJsonContentType: !isLogout || hasBodyHeader,
    });

    if (!originCheck.ok) {
      const rejected = NextResponse.json(
        { error: originCheck.error, code: "CSRF_ORIGIN_REJECTED" },
        { status: originCheck.status }
      );
      const secHeaders = buildBaselineSecurityHeaders({
        isDevelopment: isDev,
        isHttps,
        isSensitiveRoute: true,
      });
      for (const [k, v] of Object.entries(secHeaders)) {
        rejected.headers.set(k, v);
      }
      rejected.headers.set(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'"
      );
      return rejected;
    }

    const response = NextResponse.next();
    const secHeaders = buildBaselineSecurityHeaders({
      isDevelopment: isDev,
      isHttps,
      isSensitiveRoute: true,
    });
    for (const [k, v] of Object.entries(secHeaders)) {
      response.headers.set(k, v);
    }
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'"
    );
    return response;
  }

  // Page navigations: generate per-request nonce + strict CSP + sensitive cache-control
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = Buffer.from(nonceBytes).toString("base64");

  const csp = buildContentSecurityPolicy({
    nonce,
    isDevelopment: isDev,
    isHttps,
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  const isSensitivePage = isSensitiveHtmlPath(pathname);
  const secHeaders = buildBaselineSecurityHeaders({
    nonce,
    isDevelopment: isDev,
    isHttps,
    isSensitiveRoute: isSensitivePage,
  });
  for (const [k, v] of Object.entries(secHeaders)) {
    response.headers.set(k, v);
  }
  response.headers.set("Content-Security-Policy", csp);

  return response;
}

export const config = {
  matcher: [
    "/api/v1/:path*",
    {
      source:
        "/((?!_next/static|_next/image|assets/|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
