// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedUser,
  unauthorizedResponse,
} from "@/features/auth/server/request-auth";
import { getAttendanceService } from "@/server/attendance-service";
import { toSafeApiErrorResponse } from "@/server/api-errors";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/v1/sessions/[sessionId]">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const { sessionId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.getSessionDetail(actor, sessionId);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json(res.data);
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to load attendance session.");
  }
}

