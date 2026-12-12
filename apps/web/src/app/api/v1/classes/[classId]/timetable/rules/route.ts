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

const UpdateRulesSchema = z.object({
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rules: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(1).max(7),
        periodSeq: z.number().int().min(1).max(12),
        subjectId: z.string().trim().min(1).max(120),
        teacherUserId: z.string().trim().min(1).max(120),
        startLocalTime: z.string().regex(HH_MM_RE),
        endLocalTime: z.string().regex(HH_MM_RE),
      })
    )
    .min(1)
    .max(60),
});

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/classes/[classId]/timetable/rules">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 64 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = UpdateRulesSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid timetable rule payload" },
        { status: 400 }
      );
    }

    const { classId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.upsertTimetableRules(actor, {
      classId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ rules: res.data }, { status: 201 });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to update timetable rules.");
  }
}
