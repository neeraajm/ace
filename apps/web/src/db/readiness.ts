// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import postgres from "postgres";
import { validateDatabaseEnvironment } from "./env-guard";
import { getSharedSqlClientIfMatching } from "./index";
import { verifyMigrationArtifacts } from "./migrations";
import { resolveStorageMode } from "./storage-mode";

export type ReadinessCode =
  | "READY"
  | "READY_JSON_DEV"
  | "CONFIGURATION_INVALID"
  | "DATABASE_UNAVAILABLE"
  | "DATABASE_UNINITIALIZED"
  | "MIGRATIONS_PENDING"
  | "DATASET_UNINITIALIZED";

export interface ReadinessChecks {
  config: "valid" | "invalid";
  connection: "up" | "down" | "not_applicable" | "unknown";
  schema: "initialized" | "uninitialized" | "not_applicable" | "unknown";
  migrations:
    | "up_to_date"
    | "pending"
    | "not_applied"
    | "untracked"
    | "not_applicable"
    | "unknown";
  dataset: "initialized" | "empty" | "synthetic_json" | "unknown";
}

export interface ReadinessEvaluation {
  httpStatus: 200 | 503;
  ok: boolean;
  ready: boolean;
  checkType: "readiness";
  service: "ace-web";
  status: "ready" | "not_ready" | "misconfigured";
  code: ReadinessCode;
  mode: "official" | "poc";
  storageMode: "json" | "postgres" | "invalid";
  databaseRequired: boolean;
  checks: ReadinessChecks;
  nowUtc: string;
}

export interface PostgresProbeSnapshot {
  migrationsTableExists: boolean;
  institutionsTableExists: boolean;
  appliedMigrationsCount: number;
  latestAppliedWhen: number | null;
  hasInstitutionRecord: boolean;
}

export type PostgresReadinessProbe = (
  databaseUrl: string,
  timeoutMs: number
) => Promise<PostgresProbeSnapshot>;

const DEFAULT_READINESS_TIMEOUT_MS = 3000;

function isUndefinedTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const cand = err as { code?: unknown; cause?: unknown };
  if (cand.code === "42P01") return true;
  return cand.cause ? isUndefinedTableError(cand.cause) : false;
}

export async function probePostgresReadiness(
  databaseUrl: string,
  timeoutMs: number = DEFAULT_READINESS_TIMEOUT_MS
): Promise<PostgresProbeSnapshot> {
  let sharedClient: ReturnType<typeof postgres> | null = null;
  try {
    sharedClient = getSharedSqlClientIfMatching(databaseUrl);
  } catch {
    sharedClient = null;
  }

  const ownsClient = sharedClient === null;
  const client =
    sharedClient ??
    postgres(databaseUrl, {
      max: 1,
      connect_timeout: Math.max(1, Math.ceil(timeoutMs / 1000)),
      idle_timeout: 2,
    });

  const runProbe = async (): Promise<PostgresProbeSnapshot> => {
    try {
      // Fast path for initialized databases: single read-only SELECT round-trip.
      const fastRows = await client<
        {
          migration_count: number;
          latest_created_at: string | number | null;
          has_institution: boolean;
        }[]
      >`
        SELECT
          (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS migration_count,
          (SELECT max(created_at) FROM drizzle.__drizzle_migrations) AS latest_created_at,
          EXISTS(SELECT 1 FROM public.institutions) AS has_institution
      `;
      const row = fastRows[0];
      const latestParsed =
        row?.latest_created_at !== undefined && row?.latest_created_at !== null
          ? Number(row.latest_created_at)
          : null;
      return {
        migrationsTableExists: true,
        institutionsTableExists: true,
        appliedMigrationsCount: row?.migration_count ?? 0,
        latestAppliedWhen:
          latestParsed !== null && Number.isFinite(latestParsed) ? latestParsed : null,
        hasInstitutionRecord: Boolean(row?.has_institution),
      };
    } catch (err) {
      if (!isUndefinedTableError(err)) {
        throw err;
      }

      // Uninitialized / partially migrated fallback: explicit catalog checks.
      const tableRows = await client<
        {
          has_migrations: boolean;
          has_institutions: boolean;
        }[]
      >`
        SELECT
          to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS has_migrations,
          to_regclass('public.institutions') IS NOT NULL AS has_institutions
      `;
      const hasMigrations = Boolean(tableRows[0]?.has_migrations);
      const hasInstitutions = Boolean(tableRows[0]?.has_institutions);

      let appliedMigrationsCount = 0;
      let latestAppliedWhen: number | null = null;
      if (hasMigrations) {
        const migRows = await client<
          { c: number; latest_created_at: string | number | null }[]
        >`
          SELECT count(*)::int AS c, max(created_at) AS latest_created_at
          FROM drizzle.__drizzle_migrations
        `;
        appliedMigrationsCount = migRows[0]?.c ?? 0;
        const parsed =
          migRows[0]?.latest_created_at !== undefined &&
          migRows[0]?.latest_created_at !== null
            ? Number(migRows[0].latest_created_at)
            : null;
        latestAppliedWhen = parsed !== null && Number.isFinite(parsed) ? parsed : null;
      }

      let hasInstitutionRecord = false;
      if (hasInstitutions) {
        const instRows = await client<{ present: boolean }[]>`
          SELECT EXISTS(SELECT 1 FROM public.institutions) AS present
        `;
        hasInstitutionRecord = Boolean(instRows[0]?.present);
      }

      return {
        migrationsTableExists: hasMigrations,
        institutionsTableExists: hasInstitutions,
        appliedMigrationsCount,
        latestAppliedWhen,
        hasInstitutionRecord,
      };
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("Readiness check timed out"));
      }, timeoutMs);
    });

    return await Promise.race([runProbe(), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (ownsClient) {
      await client.end({ timeout: 2 }).catch(() => undefined);
    }
  }
}

export interface EvaluateReadinessOptions {
  env?: NodeJS.ProcessEnv;
  migrationsDir?: string;
  timeoutMs?: number;
  probePostgres?: PostgresReadinessProbe;
}

/**
 * Evaluates bounded, read-only database & schema readiness without mutating state
 * or leaking infrastructure/connection details in public responses.
 */
export async function evaluateDatabaseReadiness(
  options: EvaluateReadinessOptions = {}
): Promise<ReadinessEvaluation> {
  const env = options.env ?? process.env;
  const nowUtc = new Date().toISOString();
  const mode: "official" | "poc" =
    env.ATTENDANCE_POC_MODE === "false" ? "official" : "poc";

  let storageConfig: ReturnType<typeof resolveStorageMode>;
  try {
    storageConfig = resolveStorageMode(env);
  } catch {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "misconfigured",
      code: "CONFIGURATION_INVALID",
      mode,
      storageMode: "invalid",
      databaseRequired: true,
      checks: {
        config: "invalid",
        connection: "unknown",
        schema: "unknown",
        migrations: "unknown",
        dataset: "unknown",
      },
      nowUtc,
    };
  }

  const effectiveMode: "official" | "poc" = storageConfig.isOfficialProduction
    ? "official"
    : mode;

  if (storageConfig.mode === "json") {
    return {
      httpStatus: 200,
      ok: true,
      ready: true,
      checkType: "readiness",
      service: "ace-web",
      status: "ready",
      code: "READY_JSON_DEV",
      mode: effectiveMode,
      storageMode: "json",
      databaseRequired: false,
      checks: {
        config: "valid",
        connection: "not_applicable",
        schema: "not_applicable",
        migrations: "not_applicable",
        dataset: "synthetic_json",
      },
      nowUtc,
    };
  }

  const databaseUrl = env.DATABASE_URL?.trim();
  let artifactSummary: ReturnType<typeof verifyMigrationArtifacts>;
  try {
    validateDatabaseEnvironment({
      databaseUrl,
      unpooledUrl: env.DATABASE_URL_UNPOOLED,
      env,
    });
    artifactSummary = verifyMigrationArtifacts(options.migrationsDir);
  } catch {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "misconfigured",
      code: "CONFIGURATION_INVALID",
      mode: effectiveMode,
      storageMode: "postgres",
      databaseRequired: true,
      checks: {
        config: "invalid",
        connection: "unknown",
        schema: "unknown",
        migrations: "unknown",
        dataset: "unknown",
      },
      nowUtc,
    };
  }

  const probe = options.probePostgres ?? probePostgresReadiness;
  const timeoutMs = options.timeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS;

  let snapshot: PostgresProbeSnapshot;
  try {
    snapshot = await probe(databaseUrl!, timeoutMs);
  } catch {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "not_ready",
      code: "DATABASE_UNAVAILABLE",
      mode: effectiveMode,
      storageMode: "postgres",
      databaseRequired: true,
      checks: {
        config: "valid",
        connection: "down",
        schema: "unknown",
        migrations: "unknown",
        dataset: "unknown",
      },
      nowUtc,
    };
  }

  const schemaState = snapshot.institutionsTableExists
    ? "initialized"
    : "uninitialized";

  let migrationsState: ReadinessChecks["migrations"];
  if (!snapshot.migrationsTableExists) {
    migrationsState = snapshot.institutionsTableExists
      ? "untracked"
      : "not_applied";
  } else if (
    snapshot.appliedMigrationsCount >= artifactSummary.count &&
    snapshot.latestAppliedWhen !== null &&
    snapshot.latestAppliedWhen >= artifactSummary.latestWhen
  ) {
    migrationsState = "up_to_date";
  } else {
    migrationsState = "pending";
  }

  const datasetState = snapshot.hasInstitutionRecord ? "initialized" : "empty";

  if (!snapshot.institutionsTableExists) {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "not_ready",
      code: "DATABASE_UNINITIALIZED",
      mode: effectiveMode,
      storageMode: "postgres",
      databaseRequired: true,
      checks: {
        config: "valid",
        connection: "up",
        schema: schemaState,
        migrations: migrationsState,
        dataset: datasetState,
      },
      nowUtc,
    };
  }

  if (migrationsState !== "up_to_date") {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "not_ready",
      code: "MIGRATIONS_PENDING",
      mode: effectiveMode,
      storageMode: "postgres",
      databaseRequired: true,
      checks: {
        config: "valid",
        connection: "up",
        schema: schemaState,
        migrations: migrationsState,
        dataset: datasetState,
      },
      nowUtc,
    };
  }

  if (!snapshot.hasInstitutionRecord) {
    return {
      httpStatus: 503,
      ok: false,
      ready: false,
      checkType: "readiness",
      service: "ace-web",
      status: "not_ready",
      code: "DATASET_UNINITIALIZED",
      mode: effectiveMode,
      storageMode: "postgres",
      databaseRequired: true,
      checks: {
        config: "valid",
        connection: "up",
        schema: schemaState,
        migrations: migrationsState,
        dataset: datasetState,
      },
      nowUtc,
    };
  }

  return {
    httpStatus: 200,
    ok: true,
    ready: true,
    checkType: "readiness",
    service: "ace-web",
    status: "ready",
    code: "READY",
    mode: effectiveMode,
    storageMode: "postgres",
    databaseRequired: true,
    checks: {
      config: "valid",
      connection: "up",
      schema: "initialized",
      migrations: "up_to_date",
      dataset: "initialized",
    },
    nowUtc,
  };
}
