// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/features/auth/server/request-auth";
import {
  resolveRuntimeSecurityProfile,
  validateConfiguredSessionSecret,
} from "@/db/storage-mode";
import { toSafeApiErrorResponse } from "@/server/api-errors";
import { getAttendanceService } from "@/server/attendance-service";
import { SYNTHETIC_DEMO_PASSWORD } from "@/server/fixtures/seed-data";

export async function GET() {
  try {
    const profile = resolveRuntimeSecurityProfile();
    validateConfiguredSessionSecret();
    const user = await getAuthenticatedUser();
    const service = getAttendanceService();
    const isDemoAllowed = profile.allowDemoHelpers;
    const demoAccounts = isDemoAllowed ? await service.listDemoAccounts() : [];
    return NextResponse.json({
      user,
      demoAccounts,
      demoMode: isDemoAllowed && demoAccounts.length > 0,
      ...(isDemoAllowed && demoAccounts.length > 0
        ? { demoHint: SYNTHETIC_DEMO_PASSWORD }
        : {}),
    });
  } catch (err) {
    return toSafeApiErrorResponse(err, "Unable to verify session status.");
  }
}
