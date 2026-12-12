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

const OpenSessionSchema = z.object({
  academicDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodSeq: z.number().int().min(1).max(12),
  subjectId: z.string().trim().min(1).max(120),
  classId: z.string().trim().min(1).max(120).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = OpenSessionSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid period session request" },
        { status: 400 }
      );
    }

    const service = getAttendanceService();
    const res = await service.openOrGetPeriodSession(actor, parsed.data);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ session: res.data });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to open attendance session.");
  }
}
