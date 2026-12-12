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

const HH_MM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const ExceptionSchema = z.object({
  academicDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum([
    "holiday",
    "half_day",
    "swap",
    "extra_session",
    "time_shift",
    "cancellation",
  ]),
  targetPeriodSeq: z.number().int().min(1).max(12).nullable(),
  reason: z.string().trim().min(2).max(240),
  payload: z
    .object({
      subjectId: z.string().trim().min(1).max(120).optional(),
      teacherUserId: z.string().trim().min(1).max(120).optional(),
      startLocalTime: z.string().regex(HH_MM_RE).optional(),
      endLocalTime: z.string().regex(HH_MM_RE).optional(),
      periodSeq: z.number().int().min(1).max(12).optional(),
    })
    .default({}),
});

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/classes/[classId]/schedule/exceptions">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 16 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = ExceptionSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid schedule exception" },
        { status: 400 }
      );
    }

    const { classId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.addCalendarException(actor, {
      classId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ exception: res.data }, { status: 201 });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to create schedule exception.");
  }
}
