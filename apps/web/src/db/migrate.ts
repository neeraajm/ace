// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import path from "node:path";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { verifyLiveDatabaseTarget } from "./env-guard";
import {
  ACE_MIGRATION_LOCK_ID,
  describeSafeMigrationTarget,
  getDefaultMigrationsDir,
  verifyMigrationArtifacts,
} from "./migrations";
import { resolvePostgresCliTarget } from "./storage-mode";

export interface RunMigrationsOptions {
  migrationsDir?: string;
  dryRun?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface RunMigrationsResult {
  dryRun: boolean;
  isProductionEnv: boolean;
  targetKind: "localhost" | "neon_postgres" | "external_postgres";
  connectionMode: "direct" | "pooled";
  totalCommittedMigrations: number;
  appliedBeforeCount: number;
  appliedAfterCount: number;
  newlyAppliedCount: number;
}

export async function runGuardedMigrations(
  options: RunMigrationsOptions = {}
): Promise<RunMigrationsResult> {
  const env = options.env ?? process.env;
  const migrationsDir = path.resolve(options.migrationsDir ?? getDefaultMigrationsDir());

  // 1. Validate committed SQL migrations and snapshots offline before touching any DB.
  const artifactSummary = verifyMigrationArtifacts(migrationsDir);

  // 2. Enforce explicit PostgreSQL storage mode (rejects ACE_STORAGE_MODE=json) and resolve direct URL.
  const cliTarget = resolvePostgresCliTarget(env);
  const safeTarget = describeSafeMigrationTarget(cliTarget.connectionUrl);
  if (safeTarget.connectionMode === "pooled") {
    throw new Error(
      "Refusing to run schema migrations over a pooled connection endpoint. Configure DATABASE_URL_UNPOOLED with a direct PostgreSQL connection so session advisory locks and transactional DDL remain safe."
    );
  }

  // 3. Validate endpoint parity, live database identity, and dev vs. production guards.
  const validated = await verifyLiveDatabaseTarget("reviewed_migration", {
    databaseUrl: cliTarget.pooledUrl ?? cliTarget.connectionUrl,
    unpooledUrl: cliTarget.unpooledUrl ?? cliTarget.connectionUrl,
    env,
  });

  if (options.dryRun) {
    return {
      dryRun: true,
      isProductionEnv: validated.isProductionEnv,
      targetKind: safeTarget.targetKind,
      connectionMode: safeTarget.connectionMode,
      totalCommittedMigrations: artifactSummary.count,
      appliedBeforeCount: 0,
      appliedAfterCount: 0,
      newlyAppliedCount: 0,
    };
  }

  // 4. Open a single direct connection and serialize execution via a session advisory lock.
  const client = postgres(cliTarget.connectionUrl, {
    max: 1,
    connect_timeout: 10,
  });

  let lockAcquired = false;
  try {
    await client`SELECT pg_advisory_lock(${ACE_MIGRATION_LOCK_ID})`;
    lockAcquired = true;

    const readAppliedCount = async (): Promise<number> => {
      const regRows = await client<{ exists: boolean }[]>`
        SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists
      `;
      if (!regRows[0]?.exists) return 0;
      const countRows = await client<{ c: number }[]>`
        SELECT count(*)::int AS c FROM drizzle.__drizzle_migrations
      `;
      return countRows[0]?.c ?? 0;
    };

    const appliedBeforeCount = await readAppliedCount();

    const db = drizzle(client);
    await migrate(db, { migrationsFolder: migrationsDir });

    const appliedAfterCount = await readAppliedCount();

    return {
      dryRun: false,
      isProductionEnv: validated.isProductionEnv,
      targetKind: safeTarget.targetKind,
      connectionMode: safeTarget.connectionMode,
      totalCommittedMigrations: artifactSummary.count,
      appliedBeforeCount,
      appliedAfterCount,
      newlyAppliedCount: Math.max(0, appliedAfterCount - appliedBeforeCount),
    };
  } finally {
    if (lockAcquired) {
      await client`SELECT pg_advisory_unlock(${ACE_MIGRATION_LOCK_ID})`.catch(
        () => undefined
      );
    }
    await client.end({ timeout: 5 });
  }
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  runGuardedMigrations({ dryRun })
    .then((res) => {
      console.log(
        dryRun
          ? "ACE database migration dry-run check PASSED:"
          : "ACE database migrations completed:",
        res
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error(
        "ACE database migration failed:",
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    });
}
