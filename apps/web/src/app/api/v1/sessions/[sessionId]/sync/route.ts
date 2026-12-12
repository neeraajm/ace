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

const SyncMutationSchema = z.object({
  mutationId: z.string().min(8).max(120),
  studentId: z.string().trim().min(1).max(120),
  status: z.enum(["present", "absent", "excused", "late"]),
  clientRevision: z.number().int().min(0).max(100_000).optional(),
  clientTimestampMs: z.number().finite().optional(),
});

const SyncBatchSchema = z.object({
  batchId: z.string().min(8).max(120),
  confirm: z.boolean().optional(),
  mutations: z.array(SyncMutationSchema).max(200),
});

export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ sessionId: string }> }
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 64 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = SyncBatchSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid sync payload" },
        { status: 400 }
      );
    }

    const { sessionId } = await ctx.params;
    const service = getAttendanceService();
    const res = await service.syncSessionBatch(actor, {
      sessionId,
      ...parsed.data,
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error: res.error,
          ...(res.details ?? {}),
        },
        { status: res.status }
      );
    }

    return NextResponse.json(res.data);
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to sync session mutations.");
  }
}
