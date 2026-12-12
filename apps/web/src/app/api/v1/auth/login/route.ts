// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateConfiguredSessionSecret } from "@/db/storage-mode";
import { extractTrustedClientIp } from "@/features/auth/server/client-ip";
import {
  SESSION_COOKIE_NAME,
  shouldUseSecureCookie,
} from "@/features/auth/server/crypto";
import { readBoundedJsonBody } from "@/features/auth/server/origin";
import { RateLimiterUnavailableError } from "@/features/auth/server/rate-limit";
import { toSafeApiErrorResponse } from "@/server/api-errors";
import { getAttendanceService } from "@/server/attendance-service";

const LoginSchema = z.object({
  loginIdentifier: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(256),
});

export async function POST(request: NextRequest) {
  try {
    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = LoginSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Login identifier and password are required" },
        { status: 400 }
      );
    }

    validateConfiguredSessionSecret();

    const clientIpInfo = extractTrustedClientIp({ headers: request.headers });
    const service = getAttendanceService();
    const res = await service.authenticateWithToken(
      parsed.data.loginIdentifier,
      parsed.data.password,
      { trustedClientIp: clientIpInfo.ip }
    );
    if (!res.ok) {
      const headers =
        res.status === 429 && typeof res.details?.retryAfterSeconds === "number"
          ? { "Retry-After": String(res.details.retryAfterSeconds) }
          : undefined;
      return NextResponse.json(
        { error: res.error },
        { status: res.status, headers }
      );
    }

    const isHttps = shouldUseSecureCookie(
      request.nextUrl.protocol,
      request.headers
    );
    const response = NextResponse.json({ user: res.data.user });
    response.cookies.set(SESSION_COOKIE_NAME, res.data.sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (err) {
    if (err instanceof RateLimiterUnavailableError) {
      return NextResponse.json(
        {
          error: "Authentication protection is temporarily unavailable. Please retry shortly.",
          code: "RATE_LIMIT_UNAVAILABLE",
        },
        { status: 503 }
      );
    }
    return toSafeApiErrorResponse(
      err,
      "Authentication service is temporarily unavailable."
    );
  }
}
