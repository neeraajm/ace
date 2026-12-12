// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextResponse } from "next/server";
import { evaluateDatabaseReadiness } from "@/db/readiness";

/**
 * Bounded, read-only database & schema readiness probe. Returns HTTP 200 only when
 * storage is ready (`postgres` connected + migrated + initialized, or dev `json`),
 * and HTTP 503 without leaking infrastructure or credential details otherwise.
 */
export async function GET() {
  const result = await evaluateDatabaseReadiness();
  const { httpStatus, ...payload } = result;
  return NextResponse.json(payload, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
