// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { NextResponse } from "next/server";
import { validateDatabaseEnvironment } from "@/db/env-guard";
import { resolveRuntimeSecurityProfile, resolveStorageMode } from "@/db/storage-mode";
import {
  ACE_LICENSE_SPDX,
  resolveSourceCodeDisclosure,
} from "@/lib/legal/source-code";

/**
 * Inexpensive application liveness endpoint. Never opens database connections
 * or modifies state; use `/api/v1/health/ready` for live PostgreSQL readiness.
 */
export async function GET() {
  const sourceDisclosure = resolveSourceCodeDisclosure();
  const profile = resolveRuntimeSecurityProfile();
  let storageMode: "json" | "postgres" | "invalid" = "json";
  let isOfficialProduction = profile.isPublicFacing;
  try {
    const cfg = resolveStorageMode();
    storageMode = cfg.mode;
    isOfficialProduction = cfg.isOfficialProduction || profile.isPublicFacing;
  } catch {
    storageMode = "invalid";
  }

  let dbConfigured = false;
  if (storageMode === "postgres" && process.env.DATABASE_URL) {
    try {
      validateDatabaseEnvironment({
        databaseUrl: process.env.DATABASE_URL,
        unpooledUrl: process.env.DATABASE_URL_UNPOOLED,
        env: process.env,
      });
      dbConfigured = true;
    } catch {
      dbConfigured = false;
    }
  }

  const ok = storageMode !== "invalid";
  return NextResponse.json(
    {
      ok,
      checkType: "liveness",
      readinessEndpoint: "/api/v1/health/ready",
      service: "ace-web",
      mode: isOfficialProduction ? "official" : "poc",
      storageMode,
      license: ACE_LICENSE_SPDX,
      sourceCodeConfigured: sourceDisclosure.isConfigured,
      databaseConfigured: dbConfigured,
      nowUtc: new Date().toISOString(),
    },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
