// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import "./ts-loader.ts";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import postgres from "../../apps/web/node_modules/postgres/src/index.js";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const DISPOSABLE_DB_NAME_RE = /^(ace_pg_test|attendance_ci|ace_bench)[a-z0-9_-]*$/;

export interface DisposablePgInfo {
  databaseName: string;
  user: string;
  postgresVersion: string;
}

function parsePgUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid ${label} URL`);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`${label} must use postgresql:// scheme`);
  }
  return parsed;
}

/**
 * Fails closed unless the caller explicitly opted into disposable PG testing
 * and all environment variables resolve exclusively to a local loopback test DB.
 */
export function assertDisposableEnv(env: NodeJS.ProcessEnv = process.env): {
  databaseUrl: string;
  unpooledUrl: string;
  databaseName: string;
} {
  if (env.ACE_RUN_PG_INTEGRATION !== "true") {
    throw new Error(
      "Refusing to run PostgreSQL test/benchmark without ACE_RUN_PG_INTEGRATION=true."
    );
  }
  if (env.ACE_STORAGE_MODE !== "postgres") {
    throw new Error("Expected ACE_STORAGE_MODE=postgres for disposable PG suite.");
  }
  if (
    env.ACE_DB_ENV?.trim().toLowerCase() === "production" ||
    env.ATTENDANCE_POC_MODE === "false"
  ) {
    throw new Error("Refusing to run disposable PG suite in production env mode.");
  }
  for (const forbidden of [
    "ACE_EXPECTED_NEON_PROJECT_ID",
    "ACE_EXPECTED_DB_ENDPOINT",
    "NEON_BRANCH_ID",
    "NEON_BRANCH",
  ]) {
    if (env[forbidden]) {
      throw new Error(
        `Refusing to run disposable PG suite with Neon guard variable "${forbidden}" present.`
      );
    }
  }

  const rawUrl = env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error("DATABASE_URL must be set for disposable PG suite.");
  }
  const rawUnpooled = env.DATABASE_URL_UNPOOLED || rawUrl;

  for (const [label, candidate] of [
    ["DATABASE_URL", rawUrl],
    ["DATABASE_URL_UNPOOLED", rawUnpooled],
  ] as const) {
    const parsed = parsePgUrl(candidate, label);
    const host = parsed.hostname.toLowerCase();
    const dbName = parsed.pathname.replace(/^\/+/, "");

    if (
      !LOOPBACK_HOSTS.has(host) ||
      host.includes("neon.tech") ||
      dbName === "neondb"
    ) {
      throw new Error(
        `Refusing to run disposable PG suite against non-disposable target (${host}/${dbName}).`
      );
    }
    if (!DISPOSABLE_DB_NAME_RE.test(dbName)) {
      throw new Error(
        `Refusing to run disposable PG suite against unexpected DB name "${dbName}".`
      );
    }
  }

  const parsedMain = parsePgUrl(rawUrl, "DATABASE_URL");
  const parsedUnpooled = parsePgUrl(rawUnpooled, "DATABASE_URL_UNPOOLED");
  if (parsedMain.pathname !== parsedUnpooled.pathname) {
    throw new Error("DATABASE_URL and DATABASE_URL_UNPOOLED must target the same test DB.");
  }

  return {
    databaseUrl: rawUrl,
    unpooledUrl: rawUnpooled,
    databaseName: parsedMain.pathname.replace(/^\/+/, ""),
  };
}

/**
 * Verifies against the live socket that this PostgreSQL server is local 18.x,
 * not Neon, and carries an explicit disposable database name.
 */
export async function assertDisposableServer(
  databaseUrl: string
): Promise<DisposablePgInfo> {
  assertDisposableEnv({ ...process.env, DATABASE_URL: databaseUrl });
  const sql = postgres(databaseUrl, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    const rows = await sql<
      {
        db: string;
        usr: string;
        ver: string;
        neon_project: string | null;
        neon_branch: string | null;
      }[]
    >`
      SELECT
        current_database() AS db,
        current_user AS usr,
        current_setting('server_version') AS ver,
        current_setting('neon.project_id', true) AS neon_project,
        current_setting('neon.branch_id', true) AS neon_branch
    `;
    const row = rows[0];
    assert.ok(row, "Failed to query PostgreSQL identity");
    assert.equal(row.neon_project, null, "Refusing to run against a Neon project");
    assert.equal(row.neon_branch, null, "Refusing to run against a Neon branch");
    assert.match(row.ver, /^18\./, `Expected PostgreSQL 18.x, got ${row.ver}`);
    assert.match(row.db, DISPOSABLE_DB_NAME_RE);

    // Stamp an out-of-public disposable marker schema so `public` keeps exact app table count.
    await sql`CREATE SCHEMA IF NOT EXISTS _ace_test_meta`;
    await sql`
      CREATE TABLE IF NOT EXISTS _ace_test_meta.disposable_marker (
        id int PRIMARY KEY,
        marker text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `;
    await sql`
      INSERT INTO _ace_test_meta.disposable_marker (id, marker)
      VALUES (1, 'ace-disposable-pg18-test-target')
      ON CONFLICT (id) DO NOTHING
    `;

    return {
      databaseName: row.db,
      user: row.usr,
      postgresVersion: row.ver,
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export async function resetAppSingletons(): Promise<void> {
  const { closeDb } = await import("../../apps/web/src/db/index.ts");
  await closeDb();

  const g = globalThis as Record<string, unknown>;
  delete g.__attendanceService;
  delete g.__attendanceServiceVersion;
  delete g.__attendanceRateBuckets;
  delete g.__aceAttendanceService;
}

export async function resetDisposableSchema(
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const { databaseUrl } = assertDisposableEnv(env);
  await resetAppSingletons();
  await assertDisposableServer(databaseUrl);

  const sql = postgres(databaseUrl, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`DROP SCHEMA IF EXISTS public CASCADE`;
    await sql`DROP SCHEMA IF EXISTS drizzle CASCADE`;
    await sql`CREATE SCHEMA public`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

export async function resetAndMigrateDisposableDb(
  env: NodeJS.ProcessEnv = process.env
) {
  await resetDisposableSchema(env);
  const { runGuardedMigrations } = await import("../../apps/web/src/db/migrate.ts");
  return runGuardedMigrations({ env });
}

export async function resetAndSeedDemoDb(env: NodeJS.ProcessEnv = process.env) {
  await resetAndMigrateDisposableDb(env);
  const { seedDatabase } = await import("../../apps/web/src/db/seed.ts");
  return seedDatabase();
}

export function setPostgresContainerSqlLogging(
  containerName: string,
  enabled: boolean
): void {
  const mode = enabled ? "all" : "none";
  execFileSync(
    "docker",
    [
      "exec",
      containerName,
      "psql",
      "-h",
      "127.0.0.1",
      "-U",
      "ace_pg_user",
      "-d",
      "ace_pg_test",
      "-c",
      `ALTER SYSTEM SET log_statement = '${mode}';`,
      "-c",
      "SELECT pg_reload_conf();",
    ],
    { stdio: "ignore" }
  );
}

/**
 * Counts SQL statements received by PostgreSQL during `fn()` using Docker logs.
 * Captures `statement:` and extended-protocol `execute ...:` lines while skipping
 * pure `parse`/`bind` protocol chatter so each executed SQL query counts once.
 */
export async function withContainerSqlCount<T>(
  containerName: string,
  fn: () => Promise<T>
): Promise<{ result: T; sqlCount: number; durationMs: number; sampleStatements: string[] }> {
  const startedAt = new Date().toISOString();
  // Wait 20ms boundary so `--since` strictly follows any previous statements.
  await new Promise((r) => setTimeout(r, 25));
  const t0 = performance.now();
  const result = await fn();
  const durationMs = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 25));

  const proc = spawnSync(
    "docker",
    ["logs", "--since", startedAt, containerName],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );
  if (proc.error) throw proc.error;
  const combined = `${proc.stdout ?? ""}\n${proc.stderr ?? ""}`;
  const lines = combined
    .split("\n")
    .filter((line) => line.includes("[ACE_SQL ") && (line.includes("statement:") || line.includes("execute ")));

  return {
    result,
    sqlCount: lines.length,
    durationMs,
    sampleStatements: lines.slice(0, 20),
  };
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Number(sorted[idx].toFixed(2));
}
