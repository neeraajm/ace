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

const FinalizeSchema = z.object({
  expectedVersion: z.number().int().min(1).max(100_000),
  finalize: z.boolean().default(true),
  statuses: z
    .record(
      z.string().min(1).max(120),
      z.enum(["pending", "present", "absent", "excused", "late"])
    )
    .refine((obj) => Object.keys(obj).length <= 1000, {
      error: "Statuses payload exceeds allowed size",
    }),
});

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/sessions/[sessionId]/finalize">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 64 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = FinalizeSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid finalize payload" },
        { status: 400 }
      );
    }

    const { sessionId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.saveOrFinalizeSession(actor, {
      sessionId,
      ...parsed.data,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ session: res.data });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to finalize attendance session.");
  }
}
