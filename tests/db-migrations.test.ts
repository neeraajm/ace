// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const WEB_SRC = path.join(REPO_ROOT, "apps/web/src");

function resolveTsTarget(candidate: string): string | null {
  for (const suffix of ["", ".ts", ".tsx", ".json", "/index.ts"]) {
    const full = candidate + suffix;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, ctx, nextResolve) {
    if (specifier.startsWith("@/")) {
      const hit = resolveTsTarget(path.join(WEB_SRC, specifier.slice(2)));
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      ctx.parentURL?.startsWith("file://")
    ) {
      const parentDir = path.dirname(new URL(ctx.parentURL).pathname);
      const hit = resolveTsTarget(path.resolve(parentDir, specifier));
      if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
    }
    return nextResolve(specifier, ctx);
  },
  load(url, ctx, nextLoad) {
    if (url.endsWith(".json")) {
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${fs.readFileSync(new URL(url), "utf8")};`,
      };
    }
    return nextLoad(url, ctx);
  },
});

const { verifyMigrationArtifacts } = await import(
  "../apps/web/src/db/migrations.ts"
);
const {
  detectDrizzleSchemaDrift,
  runMigrationConsistencyCheck,
} = await import("../apps/web/src/db/check-migrations.ts");
const { resolvePostgresCliTarget } = await import(
  "../apps/web/src/db/storage-mode.ts"
);
const { runGuardedMigrations } = await import("../apps/web/src/db/migrate.ts");
const { runGuardedExperimentalPush } = await import(
  "../apps/web/src/db/push.ts"
);
const { evaluateDatabaseReadiness } = await import(
  "../apps/web/src/db/readiness.ts"
);

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

test("committed baseline migration defines 22 tables, 11 enums, zero secrets, and zero institution defaults", () => {
  const migrationsDir = path.join(REPO_ROOT, "apps/web/drizzle");
  const summary = verifyMigrationArtifacts(migrationsDir);

  assert.equal(summary.dialect, "postgresql");
  assert.ok(summary.count >= 1);
  assert.equal(summary.entries[0].tag, "0000_initial_schema");
  assert.equal(summary.entries[0].sha256.length, 64);

  const sql = fs.readFileSync(
    path.join(migrationsDir, "0000_initial_schema.sql"),
    "utf8",
  );
  const enumMatches = sql.match(/^CREATE TYPE /gm) ?? [];
  const tableMatches = sql.match(/^CREATE TABLE /gm) ?? [];
  assert.equal(enumMatches.length, 11);
  assert.equal(tableMatches.length, 22);

  // Neutral institution-agnostic baseline without seeded data or destructive drops
  assert.match(sql, /"timezone" text DEFAULT 'UTC' NOT NULL/);
  assert.doesNotMatch(sql, /Asia\/Kolkata/i);
  assert.doesNotMatch(sql, /\bINSERT INTO\b/i);
  assert.doesNotMatch(sql, /\bDROP TABLE\b|\bDROP TYPE\b|\bTRUNCATE\b/i);
  assert.doesNotMatch(sql, /postgres(?:ql)?:\/\//i);
  assert.doesNotMatch(sql, /DemoPass@123/);

  // Migration runner stays cleanly separated from seed and importer modules
  const migrateSource = fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/db/migrate.ts"),
    "utf8",
  );
  assert.equal(migrateSource.includes("seedDatabase"), false);
  assert.equal(migrateSource.includes("importWorkspaceStateToPostgres"), false);
});

test("verifyMigrationArtifacts detects missing, corrupt, unjournaled, or unsafe migration files", () => {
  const realDir = path.join(REPO_ROOT, "apps/web/drizzle");
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ace-mig-artifacts-"));

  try {
    // 1. Orphaned unjournaled SQL file
    const orphanDir = path.join(tmpRoot, "orphan");
    copyDir(realDir, orphanDir);
    fs.writeFileSync(path.join(orphanDir, "9999_stray.sql"), "SELECT 1;\n");
    assert.throws(() => verifyMigrationArtifacts(orphanDir), /unjournaled/);

    // 2. Empty migration SQL
    const emptyDir = path.join(tmpRoot, "empty");
    copyDir(realDir, emptyDir);
    fs.writeFileSync(path.join(emptyDir, "0000_initial_schema.sql"), "   \n");
    assert.throws(() => verifyMigrationArtifacts(emptyDir), /is empty/);

    // 3. Embedded connection URI inside migration SQL
    const uriDir = path.join(tmpRoot, "uri");
    copyDir(realDir, uriDir);
    fs.appendFileSync(
      path.join(uriDir, "0000_initial_schema.sql"),
      "\n-- postgresql://user:pass@localhost:5432/db\n",
    );
    assert.throws(() => verifyMigrationArtifacts(uriDir), /disallowed pattern/);

    // 4. Missing snapshot JSON
    const missingSnapDir = path.join(tmpRoot, "missing-snap");
    copyDir(realDir, missingSnapDir);
    fs.rmSync(path.join(missingSnapDir, "meta/0000_snapshot.json"));
    assert.throws(
      () => verifyMigrationArtifacts(missingSnapDir),
      /Missing schema snapshot/,
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("runMigrationConsistencyCheck verifies committed migrations and detects unrepresented schema drift", () => {
  // Real repo must pass offline consistency + zero-drift check cleanly
  const ok = runMigrationConsistencyCheck();
  assert.equal(ok.drizzleCheckPassed, true);
  assert.equal(ok.driftCheckPassed, true);
  assert.ok(ok.summary.count >= 1);

  // Temp copy with modified TypeScript schema must fail drift detection without touching repo
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-drift-test-"));
  try {
    const tmpMigrations = path.join(tmpDir, "drizzle");
    copyDir(path.join(REPO_ROOT, "apps/web/drizzle"), tmpMigrations);

    const tmpSchema = path.join(tmpDir, "schema.ts");
    const originalSchema = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/db/schema.ts"),
      "utf8",
    );
    fs.writeFileSync(
      tmpSchema,
      `${originalSchema}\nexport const driftProbe = pgTable("drift_probe", { id: uuid("id").primaryKey() });\n`,
    );

    assert.throws(
      () =>
        detectDrizzleSchemaDrift({
          migrationsDir: tmpMigrations,
          schemaPath: tmpSchema,
        }),
      /Schema drift detected/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolvePostgresCliTarget, runGuardedMigrations, and runGuardedExperimentalPush enforce JSON rejection, parity, and auth guards", async () => {
  // Prefer direct unpooled URL when both pooled and direct are configured
  const target = resolvePostgresCliTarget({
    ACE_STORAGE_MODE: "postgres",
    DATABASE_URL: "postgresql://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb",
    DATABASE_URL_UNPOOLED: "postgresql://u:p@ep-abc.ap-southeast-1.aws.neon.tech/neondb",
  });
  assert.equal(
    target.connectionUrl,
    "postgresql://u:p@ep-abc.ap-southeast-1.aws.neon.tech/neondb",
  );

  // Reject JSON storage mode even if DB URLs are present
  await assert.rejects(
    () =>
      runGuardedMigrations({
        env: {
          ACE_STORAGE_MODE: "json",
          DATABASE_URL: "postgresql://u:p@localhost:5432/attendance",
          DATABASE_URL_UNPOOLED: "postgresql://u:p@localhost:5432/attendance",
        },
      }),
    /ACE_STORAGE_MODE=json/,
  );

  await assert.rejects(
    () =>
      runGuardedExperimentalPush([], {
        ACE_STORAGE_MODE: "json",
        DATABASE_URL: "postgresql://u:p@localhost:5432/attendance",
      }),
    /ACE_STORAGE_MODE=json/,
  );

  // Reject missing DB configuration
  assert.throws(
    () => resolvePostgresCliTarget({ ACE_STORAGE_MODE: "postgres" }),
    /PostgreSQL connection is not configured/,
  );

  // Reject production schema push unconditionally
  await assert.rejects(
    () =>
      runGuardedExperimentalPush([], {
        NODE_ENV: "production",
        ATTENDANCE_POC_MODE: "false",
        ACE_DB_ENV: "production",
        ACE_STORAGE_MODE: "postgres",
        DATABASE_URL: "postgresql://u:p@127.0.0.1:1/empty",
        ACE_ALLOW_EXPERIMENTAL_PUSH: "true",
      }),
    /Prohibited operation/,
  );

  // Reject pooled connection when DATABASE_URL_UNPOOLED is absent (never silently fall back to Neon pooler)
  await assert.rejects(
    () =>
      runGuardedMigrations({
        env: {
          ACE_STORAGE_MODE: "postgres",
          ACE_DB_ENV: "development",
          ACE_IGNORE_DOT_NEON: "true",
          DATABASE_URL:
            "postgresql://u:p@ep-abc-pooler.ap-southeast-1.aws.neon.tech/neondb",
        },
      }),
    /pooled connection endpoint/i,
  );

  // Reject pooled vs unpooled endpoint mismatch
  await assert.rejects(
    () =>
      runGuardedMigrations({
        env: {
          ACE_STORAGE_MODE: "postgres",
          ACE_DB_ENV: "development",
          ACE_IGNORE_DOT_NEON: "true",
          DATABASE_URL:
            "postgresql://u:p@ep-one-pooler.ap-southeast-1.aws.neon.tech/neondb",
          DATABASE_URL_UNPOOLED:
            "postgresql://u:p@ep-two.ap-southeast-1.aws.neon.tech/neondb",
        },
      }),
    /does not match DATABASE_URL_UNPOOLED endpoint/,
  );

  // Reject unauthorized production migration BEFORE opening any network socket
  await assert.rejects(
    () =>
      runGuardedMigrations({
        env: {
          NODE_ENV: "production",
          ATTENDANCE_POC_MODE: "false",
          ACE_DB_ENV: "production",
          ACE_STORAGE_MODE: "postgres",
          ACE_IGNORE_DOT_NEON: "true",
          DATABASE_URL_UNPOOLED: "postgresql://u:p@127.0.0.1:1/empty",
        },
      }),
    /ACE_ALLOW_PROD_MIGRATION=YES/,
  );

  // Reject unapproved remote schema push BEFORE opening any network socket
  await assert.rejects(
    () =>
      runGuardedExperimentalPush([], {
        NODE_ENV: "development",
        ACE_DB_ENV: "development",
        ACE_STORAGE_MODE: "postgres",
        ACE_IGNORE_DOT_NEON: "true",
        DATABASE_URL_UNPOOLED: "postgresql://u:p@remote-dev.example.com:5432/ace",
      }),
    /ACE_ALLOW_EXPERIMENTAL_PUSH=true/,
  );
});

test("evaluateDatabaseReadiness separates dev JSON, misconfiguration, unreachable PG, uninitialized schema, pending migrations, and ready PG", async () => {
  // 1. Non-production JSON mode returns 200 without probing Postgres
  let probeCalled = false;
  const jsonDev = await evaluateDatabaseReadiness({
    env: {
      NODE_ENV: "development",
      ATTENDANCE_POC_MODE: "true",
      ACE_STORAGE_MODE: "json",
    },
    probePostgres: async () => {
      probeCalled = true;
      throw new Error("Should not call Postgres in JSON mode");
    },
  });
  assert.equal(probeCalled, false);
  assert.equal(jsonDev.httpStatus, 200);
  assert.equal(jsonDev.ready, true);
  assert.equal(jsonDev.code, "READY_JSON_DEV");
  assert.equal(jsonDev.storageMode, "json");

  // 2. Official production refusing JSON mode returns 503 CONFIGURATION_INVALID
  const invalidProdJson = await evaluateDatabaseReadiness({
    env: {
      NODE_ENV: "production",
      ATTENDANCE_POC_MODE: "false",
      ACE_STORAGE_MODE: "json",
      DATABASE_URL: "postgresql://u:p@localhost:5432/ace",
    },
  });
  assert.equal(invalidProdJson.httpStatus, 503);
  assert.equal(invalidProdJson.ready, false);
  assert.equal(invalidProdJson.code, "CONFIGURATION_INVALID");

  // 3. Unreachable Postgres returns 503 DATABASE_UNAVAILABLE without leaking host/credentials
  const basePgEnv = {
    NODE_ENV: "production",
    ATTENDANCE_POC_MODE: "false",
    ACE_DB_ENV: "production",
    ACE_STORAGE_MODE: "postgres",
    ACE_IGNORE_DOT_NEON: "true",
    DATABASE_URL: "postgresql://secretuser:secretpass@127.0.0.1:1/secretdb",
  };
  const unreachable = await evaluateDatabaseReadiness({
    env: basePgEnv,
    timeoutMs: 1000,
  });
  assert.equal(unreachable.httpStatus, 503);
  assert.equal(unreachable.ready, false);
  assert.equal(unreachable.code, "DATABASE_UNAVAILABLE");
  assert.equal(unreachable.checks.connection, "down");
  const serialized = JSON.stringify(unreachable);
  assert.equal(serialized.includes("secretuser"), false);
  assert.equal(serialized.includes("secretpass"), false);
  assert.equal(serialized.includes("secretdb"), false);
  assert.equal(serialized.includes("127.0.0.1"), false);

  // 4. Connected empty database -> 503 DATABASE_UNINITIALIZED
  const emptySchema = await evaluateDatabaseReadiness({
    env: basePgEnv,
    probePostgres: async () => ({
      migrationsTableExists: false,
      institutionsTableExists: false,
      appliedMigrationsCount: 0,
      latestAppliedWhen: null,
      hasInstitutionRecord: false,
    }),
  });
  assert.equal(emptySchema.httpStatus, 503);
  assert.equal(emptySchema.code, "DATABASE_UNINITIALIZED");
  assert.equal(emptySchema.checks.schema, "uninitialized");

  // 5. Pushed schema without __drizzle_migrations -> 503 MIGRATIONS_PENDING (untracked)
  const untracked = await evaluateDatabaseReadiness({
    env: basePgEnv,
    probePostgres: async () => ({
      migrationsTableExists: false,
      institutionsTableExists: true,
      appliedMigrationsCount: 0,
      latestAppliedWhen: null,
      hasInstitutionRecord: true,
    }),
  });
  assert.equal(untracked.httpStatus, 503);
  assert.equal(untracked.code, "MIGRATIONS_PENDING");
  assert.equal(untracked.checks.migrations, "untracked");

  // 6. Migrations applied cleanly, empty dataset -> 503 DATASET_UNINITIALIZED
  const summary = verifyMigrationArtifacts();
  const emptyDataset = await evaluateDatabaseReadiness({
    env: basePgEnv,
    probePostgres: async () => ({
      migrationsTableExists: true,
      institutionsTableExists: true,
      appliedMigrationsCount: summary.count,
      latestAppliedWhen: summary.latestWhen,
      hasInstitutionRecord: false,
    }),
  });
  assert.equal(emptyDataset.httpStatus, 503);
  assert.equal(emptyDataset.code, "DATASET_UNINITIALIZED");
  assert.equal(emptyDataset.checks.migrations, "up_to_date");
  assert.equal(emptyDataset.checks.dataset, "empty");

  // 7. Connected + migrated + initialized -> 200 READY
  const ready = await evaluateDatabaseReadiness({
    env: basePgEnv,
    probePostgres: async () => ({
      migrationsTableExists: true,
      institutionsTableExists: true,
      appliedMigrationsCount: summary.count,
      latestAppliedWhen: summary.latestWhen,
      hasInstitutionRecord: true,
    }),
  });
  assert.equal(ready.httpStatus, 200);
  assert.equal(ready.ok, true);
  assert.equal(ready.ready, true);
  assert.equal(ready.code, "READY");
  assert.deepEqual(ready.checks, {
    config: "valid",
    connection: "up",
    schema: "initialized",
    migrations: "up_to_date",
    dataset: "initialized",
  });
});
