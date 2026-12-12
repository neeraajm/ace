// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import postgres from "../apps/web/node_modules/postgres/src/index.js";

if (process.env.ACE_RUN_PG_INTEGRATION !== "true") {
  console.error(
    "Refusing to run PostgreSQL integration suite without ACE_RUN_PG_INTEGRATION=true against a disposable local/CI database.",
  );
  process.exit(1);
}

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
const { closeDb } = await import("../apps/web/src/db/index.ts");
const { evaluateDatabaseReadiness } = await import(
  "../apps/web/src/db/readiness.ts"
);
const { seedDatabase } = await import("../apps/web/src/db/seed.ts");
const { PgWorkspaceStore } = await import("../apps/web/src/server/pg-store.ts");

async function main() {
  const url = process.env.DATABASE_URL;
  assert.ok(url, "DATABASE_URL must be set for PostgreSQL integration verification");

  const sql = postgres(url, { max: 1 });
  try {
    // 1. Verify expected schema objects exist after db:migrate
    const tables = await sql<{ table_name: string }[]>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `;
    assert.equal(
      tables.length,
      24,
      `Expected 24 public tables, found ${tables.length}`,
    );

    const enums = await sql<{ typname: string }[]>`
      SELECT t.typname
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typtype = 'e'
      ORDER BY t.typname
    `;
    assert.equal(
      enums.length,
      11,
      `Expected 11 public enums, found ${enums.length}`,
    );

    // 2. Verify migration metadata matches committed SQL SHA-256
    const artifacts = verifyMigrationArtifacts();
    const appliedRows = await sql<{ hash: string; created_at: string }[]>`
      SELECT hash, created_at
      FROM drizzle.__drizzle_migrations
      ORDER BY created_at ASC
    `;
    assert.equal(appliedRows.length, artifacts.count);
    for (let i = 0; i < artifacts.count; i++) {
      assert.equal(appliedRows[i].hash, artifacts.entries[i].sha256);
    }

    // 3. Before seeding: readiness accurately reports DATASET_UNINITIALIZED (503)
    const preSeedReady = await evaluateDatabaseReadiness();
    assert.equal(preSeedReady.httpStatus, 503);
    assert.equal(preSeedReady.code, "DATASET_UNINITIALIZED");
    assert.equal(preSeedReady.checks.migrations, "up_to_date");

    // 4. Independent synthetic demo seed + idempotency check
    const firstSeed = await seedDatabase();
    assert.equal(firstSeed.seeded, true);
    assert.equal(firstSeed.users, 49);

    const repeatSeed = await seedDatabase();
    assert.equal(repeatSeed.seeded, false);
    assert.equal(repeatSeed.users, 0);

    // 5. After seeding: readiness reports 200 READY
    const postSeedReady = await evaluateDatabaseReadiness();
    assert.equal(postSeedReady.httpStatus, 200);
    assert.equal(postSeedReady.ready, true);
    assert.equal(postSeedReady.code, "READY");

    // 6. Application PgWorkspaceStore reads migrated multi-class schema cleanly
    const store = new PgWorkspaceStore();
    const state = await store.loadWorkspaceState();
    assert.equal(state.institution.name, "ACE Demo College");
    assert.equal(state.classrooms?.length, 2);
    assert.equal(state.students.length, 42);

    // 7. Confirm unique partial index constraint enforcement inside a rolled-back probe
    const firstStudent = state.students[0];
    await assert.rejects(
      () =>
        sql`
          INSERT INTO class_enrollments (class_id, student_id, roll_no, effective_from)
          VALUES (${firstStudent.classId}, ${firstStudent.id}, ${firstStudent.rollNo}, '2026-07-01')
        `,
      /duplicate key|uq_active/i,
    );

    // 8. Verify no extra public tables created during runtime reads
    const tablesAfter = await sql<{ c: number }[]>`
      SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public'
    `;
    assert.equal(tablesAfter[0].c, 24);

    console.log("PostgreSQL migration & integration lifecycle verification PASSED.");
  } finally {
    await sql.end({ timeout: 5 });
    await closeDb();
  }
}

main().catch((err) => {
  console.error("PostgreSQL integration lifecycle verification FAILED:", err);
  process.exit(1);
});
