// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isPostgresStorageActive } from "@/db/storage-mode";
import { extractTrustedClientIp } from "@/features/auth/server/client-ip";
import {
  SESSION_COOKIE_NAME,
  shouldUseSecureCookie,
} from "@/features/auth/server/crypto";
import { readBoundedJsonBody } from "@/features/auth/server/origin";
import { acquirePasswordChangeRateLimits } from "@/features/auth/server/pg-rate-limit";
import { RateLimiterUnavailableError } from "@/features/auth/server/rate-limit";
import {
  getAuthenticatedUser,
  unauthorizedResponse,
} from "@/features/auth/server/request-auth";
import { toSafeApiErrorResponse } from "@/server/api-errors";
import { getAttendanceService } from "@/server/attendance-service";

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(256),
  newPassword: z.string().min(1, "New password is required.").max(256),
  confirmPassword: z.string().min(1, "Please confirm your new password.").max(256),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const clientIpInfo = extractTrustedClientIp({ headers: request.headers });
    const limitRes = await acquirePasswordChangeRateLimits({
      userId: actor.id,
      trustedClientIp: clientIpInfo.ip,
      usePostgres: isPostgresStorageActive(),
    });

    if (!limitRes.allowed) {
      return NextResponse.json(
        {
          error: `Too many password change attempts. Please retry in ${Math.ceil(
            limitRes.retryAfterSeconds / 60
          )} minute(s).`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limitRes.retryAfterSeconds) },
        }
      );
    }

    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = ChangePasswordSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Please fill in all password fields.",
        },
        { status: 400 }
      );
    }

    const service = getAttendanceService();
    const res = await service.changePassword(actor, parsed.data);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const isHttps = shouldUseSecureCookie(
      request.nextUrl.protocol,
      request.headers
    );

    const response = NextResponse.json({
      ok: true,
      user: res.data.user,
      message: "Password updated. Other sessions have been signed out.",
    });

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
        { error: "Rate limiter unavailable. Please retry shortly." },
        { status: 503 }
      );
    }
    return toSafeApiErrorResponse(err, "Unable to update password.");
  }
}
