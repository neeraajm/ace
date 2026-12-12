// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseStudentRosterCsv } from "@/features/attendance/metrics";
import { readBoundedJsonBody } from "@/features/auth/server/origin";
import {
  getAuthenticatedUser,
  unauthorizedResponse,
} from "@/features/auth/server/request-auth";
import { toSafeApiErrorResponse } from "@/server/api-errors";
import { getAttendanceService } from "@/server/attendance-service";

const AddStudentSchema = z.union([
  z.object({
    csvText: z.string().min(1).max(256 * 1024),
    previewOnly: z.boolean().default(false),
  }),
  z.object({
    rollNo: z.number().int().min(1).max(999),
    studentCode: z.string().trim().min(2).max(40),
    displayName: z.string().trim().min(2).max(120),
    loginIdentifier: z.string().trim().min(2).max(60).optional(),
  }),
]);

export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/v1/classes/[classId]/students">
) {
  try {
    const actor = await getAuthenticatedUser();
    if (!actor) return unauthorizedResponse();

    const bodyRes = await readBoundedJsonBody(request, 260 * 1024);
    if (!bodyRes.ok) {
      return NextResponse.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const parsed = AddStudentSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid student payload" },
        { status: 400 }
      );
    }

    const { classId } = await ctx.params;
    const service = getAttendanceService();

    if ("csvText" in parsed.data) {
      if (parsed.data.previewOnly) {
        const previewRes = await service.previewStudentRosterCsv(
          actor,
          classId,
          parsed.data.csvText
        );
        if (!previewRes.ok) {
          return NextResponse.json(
            { error: previewRes.error },
            { status: previewRes.status }
          );
        }
        return NextResponse.json(previewRes.data);
      }

      const csvRes = parseStudentRosterCsv(parsed.data.csvText);
      if (csvRes.errors.length > 0 || csvRes.rows.length === 0) {
        return NextResponse.json(
          {
            error: csvRes.errors[0] ?? "CSV contains no valid rows",
            errors: csvRes.errors,
          },
          { status: 400 }
        );
      }
      const res = await service.addOrImportStudents(actor, classId, csvRes.rows);
      if (!res.ok) {
        return NextResponse.json({ error: res.error }, { status: res.status });
      }
      return NextResponse.json({ students: res.data }, { status: 201 });
    }

    const res = await service.addOrImportStudents(actor, classId, [
      {
        lineNumber: 1,
        rollNo: parsed.data.rollNo,
        studentCode: parsed.data.studentCode.trim(),
        displayName: parsed.data.displayName.trim(),
        loginIdentifier: (
          parsed.data.loginIdentifier ?? parsed.data.studentCode
        )
          .trim()
          .toLowerCase(),
      },
    ]);
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ students: res.data }, { status: 201 });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to update class roster.");
  }
}
