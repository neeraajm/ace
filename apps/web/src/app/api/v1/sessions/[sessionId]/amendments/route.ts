// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedJsonBody } from "@/features/auth/server/origin";
import {
  getAuthenticatedUser,
  unauthorizedResponse,
} from "@/features/auth/server/request-auth";
import { toSafeApiErrorResponse } from "@/server/api-errors";
import { getAttendanceService } from "@/server/attendance-service";

const AmendSchema = z.object({
  studentId: z.string().trim().min(1).max(120),
  newStatus: z.enum(["present", "absent", "excused", "late"]),
  reason: z.string().trim().min(3).max(300),
});

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/sessions/[sessionId]/amendments">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = AmendSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid amendment payload" },
        { status: 400 }
      );
    }

    const { sessionId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.amendSessionRecord(actor, {
      sessionId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json(res.data);
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to amend session record.");
  }
}
