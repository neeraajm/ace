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

const ResolveSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  newStatus: z.enum(["present", "absent", "excused", "late"]).optional(),
  resolutionNote: z.string().trim().max(300).default(""),
});

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/corrections/[correctionId]/resolve">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 8 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = ResolveSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid resolution payload" },
        { status: 400 }
      );
    }

    const { correctionId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.resolveCorrection(actor, {
      correctionId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ correction: res.data });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to resolve correction request.");
  }
}
