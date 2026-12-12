// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export type AceStorageMode = "json" | "postgres";
export type RuntimeExposure = "development" | "preview" | "production";

export interface RuntimeSecurityProfile {
  runtimeExposure: RuntimeExposure;
  isPublicFacing: boolean;
  isDbProduction: boolean;
  pocModeRequested: boolean;
  allowDemoHelpers: boolean;
  requireStrongSessionSecret: boolean;
  failClosedRateLimiter: boolean;
}

export interface ResolvedStorageConfig {
  mode: AceStorageMode;
  explicit: boolean;
  isOfficialProduction: boolean;
  isPublicFacing: boolean;
}

const KNOWN_WEAK_SECRET_LITERALS = new Set([
  "dev-only-change-before-pilot",
  "dev-attendance-session-secret-change-me",
  "replace-with-32-plus-byte-random-hex-secret",
  "changeme",
  "secret",
  "password",
]);

/**
 * Resolves ACE's runtime security posture independently from database mutation authorization.
 * Preview deployments (`ACE_APP_ENV=preview`) enforce strict public-facing controls even
 * when paired with a non-production database (`ACE_DB_ENV=development`).
 * Never relies solely on Git branch names or Neon branch labels (`production` vs `testing`).
 */
export function resolveRuntimeSecurityProfile(
  env: Record<string, string | undefined> = process.env
): RuntimeSecurityProfile {
  const rawAppEnv = env.ACE_APP_ENV?.trim().toLowerCase() ?? "";
  if (
    rawAppEnv !== "" &&
    rawAppEnv !== "development" &&
    rawAppEnv !== "preview" &&
    rawAppEnv !== "production"
  ) {
    throw new Error(
      `Invalid ACE_APP_ENV="${env.ACE_APP_ENV}". Expected "development", "preview", or "production".`
    );
  }

  const dbEnv = env.ACE_DB_ENV?.trim().toLowerCase() ?? "";
  const isDbProduction = dbEnv === "production";
  const pocFlag = env.ATTENDANCE_POC_MODE?.trim().toLowerCase();
  const isHostedServerless = env.VERCEL === "1";

  let runtimeExposure: RuntimeExposure;
  if (rawAppEnv === "production" || isDbProduction) {
    runtimeExposure = "production";
  } else if (rawAppEnv === "preview") {
    runtimeExposure = "preview";
  } else if (rawAppEnv === "development") {
    runtimeExposure = pocFlag === "false" ? "preview" : "development";
  } else if (pocFlag === "false") {
    runtimeExposure = env.NODE_ENV === "production" ? "production" : "preview";
  } else if (isHostedServerless && pocFlag !== "true") {
    runtimeExposure = env.VERCEL_ENV === "production" ? "production" : "preview";
  } else if (
    env.NODE_ENV === "production" &&
    dbEnv !== "development" &&
    pocFlag !== "true"
  ) {
    runtimeExposure = "production";
  } else {
    runtimeExposure = "development";
  }

  const isPublicFacing = runtimeExposure !== "development";
  const pocModeRequested = pocFlag !== "false";

  return {
    runtimeExposure,
    isPublicFacing,
    isDbProduction,
    pocModeRequested,
    allowDemoHelpers: !isPublicFacing && pocModeRequested,
    requireStrongSessionSecret: isPublicFacing,
    failClosedRateLimiter: isPublicFacing,
  };
}

export function validateConfiguredSessionSecret(
  env: Record<string, string | undefined> = process.env
): string {
  const profile = resolveRuntimeSecurityProfile(env);
  const configured = env.AUTH_SESSION_SECRET?.trim() ?? "";

  if (!configured) {
    if (profile.requireStrongSessionSecret) {
      throw new Error(
        `AUTH_SESSION_SECRET must be set (minimum 32 random characters) in ${profile.runtimeExposure} mode.`
      );
    }
    return "dev-attendance-session-secret-change-me";
  }

  if (profile.requireStrongSessionSecret) {
    if (KNOWN_WEAK_SECRET_LITERALS.has(configured.toLowerCase())) {
      throw new Error(
        `AUTH_SESSION_SECRET cannot use a well-known placeholder value in ${profile.runtimeExposure} mode.`
      );
    }
    if (configured.length < 32) {
      throw new Error(
        `AUTH_SESSION_SECRET must be at least 32 characters in ${profile.runtimeExposure} mode.`
      );
    }
    if (new Set(configured).size < 8) {
      throw new Error(
        `AUTH_SESSION_SECRET lacks sufficient character diversity for ${profile.runtimeExposure} mode.`
      );
    }
    return configured;
  }

  if (configured.length >= 16) {
    return configured;
  }
  return "dev-attendance-session-secret-change-me";
}

export function resolveStorageMode(
  env: NodeJS.ProcessEnv = process.env
): ResolvedStorageConfig {
  const rawMode = env.ACE_STORAGE_MODE?.trim().toLowerCase() ?? "";
  const profile = resolveRuntimeSecurityProfile(env);
  const isOfficialProduction = profile.isDbProduction || profile.isPublicFacing;
  const hasDatabaseUrl = Boolean(env.DATABASE_URL?.trim());

  if (rawMode === "") {
    throw new Error(
      'ACE_STORAGE_MODE must be explicitly set to "json" or "postgres". Refusing to select a persistence backend implicitly.'
    );
  }

  if (rawMode !== "" && rawMode !== "json" && rawMode !== "postgres") {
    throw new Error(
      `Invalid ACE_STORAGE_MODE="${env.ACE_STORAGE_MODE}". Expected "json" or "postgres".`
    );
  }

  if (isOfficialProduction) {
    const label =
      profile.runtimeExposure === "preview" && !profile.isDbProduction
        ? "preview"
        : "production";
    if (rawMode === "json") {
      throw new Error(
        `Refusing to start with ACE_STORAGE_MODE=json in a ${label} deployment. Configure ACE_STORAGE_MODE=postgres and DATABASE_URL.`
      );
    }
    if (!hasDatabaseUrl) {
      throw new Error(
        `${label === "preview" ? "Preview" : "Production"} deployment requires DATABASE_URL to be configured for PostgreSQL persistence.`
      );
    }
    return {
      mode: "postgres",
      explicit: rawMode === "postgres",
      isOfficialProduction: true,
      isPublicFacing: profile.isPublicFacing,
    };
  }

  if (rawMode === "json") {
    return {
      mode: "json",
      explicit: true,
      isOfficialProduction: false,
      isPublicFacing: false,
    };
  }

  if (rawMode === "postgres") {
    if (!hasDatabaseUrl) {
      throw new Error(
        "ACE_STORAGE_MODE=postgres was explicitly requested, but DATABASE_URL is not configured."
      );
    }
    return {
      mode: "postgres",
      explicit: true,
      isOfficialProduction: false,
      isPublicFacing: false,
    };
  }

  throw new Error("Unsupported persistence configuration.");
}

export function isPostgresStorageActive(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return resolveStorageMode(env).mode === "postgres";
}

export interface PostgresCliTarget {
  connectionUrl: string;
  pooledUrl: string | undefined;
  unpooledUrl: string | undefined;
  isOfficialProduction: boolean;
}

export function resolvePostgresCliTarget(
  env: NodeJS.ProcessEnv = process.env
): PostgresCliTarget {
  const rawMode = env.ACE_STORAGE_MODE?.trim().toLowerCase() ?? "";
  const profile = resolveRuntimeSecurityProfile(env);
  const isOfficialProduction = profile.isDbProduction || profile.isPublicFacing;

  if (rawMode !== "" && rawMode !== "json" && rawMode !== "postgres") {
    throw new Error(
      `Invalid ACE_STORAGE_MODE="${env.ACE_STORAGE_MODE}". Expected "json" or "postgres".`
    );
  }

  if (rawMode === "json") {
    throw new Error(
      "Refusing PostgreSQL CLI operation while ACE_STORAGE_MODE=json. Explicitly select PostgreSQL mode (ACE_STORAGE_MODE=postgres) with valid database credentials."
    );
  }

  const pooledUrl = env.DATABASE_URL?.trim() || undefined;
  const unpooledUrl = env.DATABASE_URL_UNPOOLED?.trim() || undefined;
  const connectionUrl = unpooledUrl ?? pooledUrl;

  if (!connectionUrl) {
    throw new Error(
      "PostgreSQL connection is not configured (set ACE_STORAGE_MODE=postgres and DATABASE_URL_UNPOOLED or DATABASE_URL). Refusing to fall back to JSON mode."
    );
  }

  return {
    connectionUrl,
    pooledUrl,
    unpooledUrl,
    isOfficialProduction,
  };
}
