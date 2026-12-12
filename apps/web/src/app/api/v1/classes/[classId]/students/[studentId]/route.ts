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

const UpdateStudentSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  rollNo: z.number().int().min(1).max(999).optional(),
  enrollmentStatus: z.enum(["active", "inactive"]).optional(),
});

export async function PATCH(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/classes/[classId]/students/[studentId]">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = UpdateStudentSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid student update" },
        { status: 400 }
      );
    }

    const { classId, studentId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.updateStudentEnrollment(actor, {
      classId,
      studentId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ student: res.data });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to update student enrollment.");
  }
}
