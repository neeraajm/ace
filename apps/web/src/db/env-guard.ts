// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import postgres from "postgres";

export type DatabaseOperationKind =
  | "local_dev_app"
  | "experimental_sql"
  | "synthetic_seed"
  | "integration_test"
  | "experimental_schema_push"
  | "reviewed_migration"
  | "institutional_import"
  | "destructive";

export interface DatabaseEndpointInfo {
  scheme: string;
  hostname: string;
  databaseName: string;
  isLocalhost: boolean;
  isNeonHost: boolean;
  neonEndpointId: string | null;
  isPooled: boolean;
}

export interface LinkedNeonContext {
  orgId: string | null;
  projectId: string | null;
  branch: string | null;
  filePath: string;
}

export interface LiveDatabaseIdentity {
  databaseName: string | null;
  neonProjectId: string | null;
  neonBranchId: string | null;
}

export interface DatabaseEnvironmentValidationOptions {
  databaseUrl: string | undefined;
  unpooledUrl?: string | undefined;
  env?: Record<string, string | undefined>;
  cwd?: string;
  linkedContext?: LinkedNeonContext | null;
  liveIdentity?: LiveDatabaseIdentity | null;
}

export interface ValidatedDatabaseEnvironment {
  endpoint: DatabaseEndpointInfo;
  unpooledEndpoint: DatabaseEndpointInfo | null;
  isProductionEnv: boolean;
  linkedContext: LinkedNeonContext | null;
  liveIdentity: LiveDatabaseIdentity | null;
}

const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "postgres",
  "db",
]);

/**
 * Parses PostgreSQL connection URL metadata without retaining or exposing credentials.
 */
export function parseDatabaseEndpointInfo(rawUrl: string): DatabaseEndpointInfo {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("DATABASE_URL is empty.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(
      `Unsupported database URL scheme "${parsed.protocol}". Expected postgres:// or postgresql://.`,
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error("DATABASE_URL must specify a target hostname.");
  }

  const isLocalhost = LOCAL_HOSTNAMES.has(hostname);
  const isNeonHost =
    hostname.endsWith(".neon.tech") || hostname.endsWith(".aws.neon.tech");

  let neonEndpointId: string | null = null;
  let isPooled = false;
  if (isNeonHost) {
    const endpointMatch = /^(ep-[a-z0-9-]+?)(-pooler)?\./i.exec(hostname);
    if (endpointMatch) {
      neonEndpointId = endpointMatch[1].toLowerCase();
      isPooled = Boolean(endpointMatch[2]);
    }
  }

  return {
    scheme: parsed.protocol,
    hostname,
    databaseName: parsed.pathname.replace(/^\/+/, "") || "postgres",
    isLocalhost,
    isNeonHost,
    neonEndpointId,
    isPooled,
  };
}

/**
 * Walks up from `cwd` to locate the nearest `.neon` link file when present.
 * Returns null cleanly if the deployment uses plain DATABASE_URL without Neon CLI linking.
 */
export function readLinkedNeonContext(
  cwd: string = process.cwd(),
): LinkedNeonContext | null {
  let current = path.resolve(/*turbopackIgnore: true*/ cwd);
  for (;;) {
    const candidate = path.join(/*turbopackIgnore: true*/ current, ".neon");
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as {
        orgId?: unknown;
        projectId?: unknown;
        branch?: unknown;
      };
      return {
        orgId: typeof parsed.orgId === "string" ? parsed.orgId : null,
        projectId: typeof parsed.projectId === "string" ? parsed.projectId : null,
        branch: typeof parsed.branch === "string" ? parsed.branch : null,
        filePath: candidate,
      };
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

/**
 * Determines whether the execution database target resolves as production rather than
 * relying solely on branch name labels (note Neon names default dev branches "production").
 * Allows explicit `ACE_DB_ENV=development` (e.g., isolated preview testing branch) while
 * defaulting public/non-development environments conservatively to production protection.
 */
export function isProductionExecutionEnvironment(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const dbEnv = env.ACE_DB_ENV?.trim().toLowerCase() ?? "";
  if (dbEnv === "production") {
    return true;
  }
  if (dbEnv === "development") {
    return false;
  }
  if (env.ATTENDANCE_POC_MODE === "false") {
    return true;
  }
  if (env.NODE_ENV === "production" && env.ATTENDANCE_POC_MODE !== "true") {
    return true;
  }
  return false;
}

/**
 * Validates connection endpoint parity, pinned Neon project/endpoint guards, and
 * authoritative live SQL identity (when queried). Throws fail-closed on mismatch.
 */
export function validateDatabaseEnvironment(
  options: DatabaseEnvironmentValidationOptions,
): ValidatedDatabaseEnvironment {
  if (!options.databaseUrl || !options.databaseUrl.trim()) {
    throw new Error("DATABASE_URL is not configured.");
  }

  const env = options.env ?? process.env;
  const endpoint = parseDatabaseEndpointInfo(options.databaseUrl);
  const unpooledEndpoint = options.unpooledUrl?.trim()
    ? parseDatabaseEndpointInfo(options.unpooledUrl)
    : null;

  if (unpooledEndpoint) {
    if (
      endpoint.isNeonHost &&
      unpooledEndpoint.isNeonHost &&
      endpoint.neonEndpointId &&
      unpooledEndpoint.neonEndpointId &&
      endpoint.neonEndpointId !== unpooledEndpoint.neonEndpointId
    ) {
      throw new Error(
        `Database environment mismatch: DATABASE_URL endpoint (${endpoint.neonEndpointId}) does not match DATABASE_URL_UNPOOLED endpoint (${unpooledEndpoint.neonEndpointId}).`,
      );
    }
    if (endpoint.databaseName !== unpooledEndpoint.databaseName) {
      throw new Error(
        `Database name mismatch: DATABASE_URL targets "${endpoint.databaseName}" while DATABASE_URL_UNPOOLED targets "${unpooledEndpoint.databaseName}".`,
      );
    }
  }

  const expectedEndpoint = env.ACE_EXPECTED_DB_ENDPOINT?.trim().toLowerCase();
  if (expectedEndpoint) {
    if (endpoint.neonEndpointId) {
      if (endpoint.neonEndpointId !== expectedEndpoint) {
        throw new Error(
          `Database endpoint safety check failed: expected "${expectedEndpoint}", got "${endpoint.neonEndpointId}".`,
        );
      }
    } else if (endpoint.hostname !== expectedEndpoint) {
      throw new Error(
        `Database host safety check failed: expected "${expectedEndpoint}", got "${endpoint.hostname}".`,
      );
    }
  }

  const linkedContext =
    options.linkedContext !== undefined
      ? options.linkedContext
      : readLinkedNeonContext(options.cwd ?? process.cwd());

  const expectedProjectId = env.ACE_EXPECTED_NEON_PROJECT_ID?.trim();
  if (
    expectedProjectId &&
    linkedContext?.projectId &&
    linkedContext.projectId !== expectedProjectId &&
    env.ACE_IGNORE_DOT_NEON !== "true"
  ) {
    throw new Error(
      `Linked .neon project (${linkedContext.projectId}) disagrees with ACE_EXPECTED_NEON_PROJECT_ID (${expectedProjectId}).`,
    );
  }

  const liveIdentity = options.liveIdentity ?? null;
  if (liveIdentity) {
    if (
      liveIdentity.databaseName &&
      liveIdentity.databaseName !== endpoint.databaseName
    ) {
      throw new Error(
        `Connected database "${liveIdentity.databaseName}" does not match configured URL database "${endpoint.databaseName}".`,
      );
    }
    if (expectedProjectId) {
      if (!liveIdentity.neonProjectId) {
        throw new Error(
          `Expected Neon project "${expectedProjectId}", but connected database did not report neon.project_id.`,
        );
      }
      if (liveIdentity.neonProjectId !== expectedProjectId) {
        throw new Error(
          `Live Neon project mismatch: connected to "${liveIdentity.neonProjectId}", expected "${expectedProjectId}".`,
        );
      }
    }
    if (
      linkedContext?.projectId &&
      liveIdentity.neonProjectId &&
      linkedContext.projectId !== liveIdentity.neonProjectId &&
      env.ACE_IGNORE_DOT_NEON !== "true"
    ) {
      throw new Error(
        `Live Neon project (${liveIdentity.neonProjectId}) does not match local .neon project (${linkedContext.projectId}).`,
      );
    }
  }

  return {
    endpoint,
    unpooledEndpoint,
    isProductionEnv: isProductionExecutionEnvironment(env),
    linkedContext,
    liveIdentity,
  };
}

/**
 * Enforces ACE's development vs production database operation policy before execution.
 */
export function assertDatabaseOperationAllowed(
  operation: DatabaseOperationKind,
  options: DatabaseEnvironmentValidationOptions,
): ValidatedDatabaseEnvironment {
  const env = options.env ?? process.env;
  const validated = validateDatabaseEnvironment(options);
  const { isProductionEnv, endpoint } = validated;

  switch (operation) {
    case "local_dev_app":
      if (isProductionEnv) {
        throw new Error(
          "Prohibited operation: normal local development workloads must not target a production database.",
        );
      }
      return validated;

    case "experimental_sql":
    case "experimental_schema_push":
      if (isProductionEnv) {
        throw new Error(
          `Prohibited operation (${operation}): cannot run experimental SQL, schema pushes, or integration tests against a production database.`,
        );
      }
      if (!endpoint.isLocalhost && env.ACE_ALLOW_EXPERIMENTAL_PUSH !== "true") {
        throw new Error(
          "Refusing experimental schema push against a remote PostgreSQL target without explicit ACE_ALLOW_EXPERIMENTAL_PUSH=true. Use reviewed migrations (db:migrate) for shared environments.",
        );
      }
      return validated;

    case "integration_test":
      if (isProductionEnv) {
        throw new Error(
          `Prohibited operation (${operation}): cannot run experimental SQL, schema pushes, or integration tests against a production database.`,
        );
      }
      if (
        !endpoint.isLocalhost &&
        env.ACE_ALLOW_REMOTE_TESTS !== "true"
      ) {
        throw new Error(
          "Remote integration tests require explicit ACE_ALLOW_REMOTE_TESTS=true against an isolated dev target.",
        );
      }
      return validated;

    case "synthetic_seed":
      if (isProductionEnv) {
        throw new Error(
          "Prohibited operation: synthetic seeding cannot execute against a production database.",
        );
      }
      if (!endpoint.isLocalhost && env.ACE_ALLOW_DB_SEED !== "true") {
        throw new Error(
          "Refusing to run seed against a remote PostgreSQL target without explicit ACE_ALLOW_DB_SEED=true and verified target identity.",
        );
      }
      return validated;

    case "reviewed_migration":
      if (isProductionEnv && env.ACE_ALLOW_PROD_MIGRATION !== "YES") {
        throw new Error(
          "Production database migrations require explicit maintainer approval (ACE_ALLOW_PROD_MIGRATION=YES) and target verification.",
        );
      }
      return validated;

    case "institutional_import":
      if (!isProductionEnv) {
        throw new Error(
          "Prohibited operation: institutional records must never be imported into a development database.",
        );
      }
      if (env.ACE_ALLOW_INSTITUTIONAL_IMPORT !== "YES") {
        throw new Error(
          "Institutional data imports require explicit approval (ACE_ALLOW_INSTITUTIONAL_IMPORT=YES).",
        );
      }
      return validated;

    case "destructive":
      if (env.ACE_CONFIRM_DESTRUCTIVE !== "YES") {
        throw new Error(
          "Destructive database operations require explicit confirmation (ACE_CONFIRM_DESTRUCTIVE=YES).",
        );
      }
      if (isProductionEnv && env.ACE_ALLOW_PROD_DESTRUCTIVE !== "YES") {
        throw new Error(
          "Destructive operations against production are strictly restricted (ACE_ALLOW_PROD_DESTRUCTIVE=YES required).",
        );
      }
      return validated;
  }
}

/**
 * Queries the live PostgreSQL server's actual database/Neon project identity and enforces
 * the policy guard before executing sensitive database operations.
 */
export async function verifyLiveDatabaseTarget(
  operation: DatabaseOperationKind,
  options: Omit<DatabaseEnvironmentValidationOptions, "liveIdentity">,
): Promise<ValidatedDatabaseEnvironment> {
  // Enforce static target parity & operation authorization BEFORE opening any network socket.
  assertDatabaseOperationAllowed(operation, options);
  const url = options.databaseUrl!.trim();
  const sql = postgres(url, { max: 1, connect_timeout: 10 });
  try {
    const rows = await sql<{
      db_name: string | null;
      neon_project_id: string | null;
      neon_branch_id: string | null;
    }[]>`
      SELECT
        current_database() AS db_name,
        current_setting('neon.project_id', true) AS neon_project_id,
        current_setting('neon.branch_id', true) AS neon_branch_id
    `;
    const row = rows[0];
    const liveIdentity: LiveDatabaseIdentity = {
      databaseName: row?.db_name ?? null,
      neonProjectId: row?.neon_project_id ?? null,
      neonBranchId: row?.neon_branch_id ?? null,
    };
    return assertDatabaseOperationAllowed(operation, {
      ...options,
      liveIdentity,
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}
