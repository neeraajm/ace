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
  request: NextRequest,
  ctx: RouteContext<"/api/v1/classes/[classId]/overview">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const { classId } = await ctx.params;
    const dateParam = request.nextUrl.searchParams.get("date") ?? undefined;
    const service = getAttendanceService();
    const res = await service.getClassTeacherOverview(actor, classId, dateParam);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json(res.data);
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to load class overview.");
  }
}

