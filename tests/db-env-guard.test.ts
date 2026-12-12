// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import test from "node:test";
import {
  assertDatabaseOperationAllowed,
  parseDatabaseEndpointInfo,
  validateDatabaseEnvironment,
} from "../apps/web/src/db/env-guard.ts";

const DEV_POOLED =
  "postgresql://user:pass@ep-dev-endpoint-pooler.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const DEV_DIRECT =
  "postgresql://user:pass@ep-dev-endpoint.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const OTHER_DIRECT =
  "postgresql://user:pass@ep-other-endpoint.c-5.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

test("parseDatabaseEndpointInfo extracts pooled and direct Neon endpoint identities without secrets", () => {
  const pooled = parseDatabaseEndpointInfo(DEV_POOLED);
  assert.equal(pooled.hostname, "ep-dev-endpoint-pooler.c-5.ap-southeast-1.aws.neon.tech");
  assert.equal(pooled.neonEndpointId, "ep-dev-endpoint");
  assert.equal(pooled.isPooled, true);
  assert.equal(pooled.isNeonHost, true);
  assert.equal(pooled.isLocalhost, false);
  assert.equal(pooled.databaseName, "neondb");

  const direct = parseDatabaseEndpointInfo(DEV_DIRECT);
  assert.equal(direct.neonEndpointId, "ep-dev-endpoint");
  assert.equal(direct.isPooled, false);

  const local = parseDatabaseEndpointInfo("postgresql://attendance:attendance@127.0.0.1:5432/attendance");
  assert.equal(local.isLocalhost, true);
  assert.equal(local.isNeonHost, false);
  assert.equal(local.neonEndpointId, null);
});

test("validateDatabaseEnvironment rejects endpoint, database, .neon, and live SQL identity mismatches", () => {
  assert.throws(
    () =>
      validateDatabaseEnvironment({
        databaseUrl: DEV_POOLED,
        unpooledUrl: OTHER_DIRECT,
        linkedContext: null,
        env: {},
      }),
    /DATABASE_URL endpoint \(ep-dev-endpoint\) does not match DATABASE_URL_UNPOOLED endpoint \(ep-other-endpoint\)/,
  );

  assert.throws(
    () =>
      validateDatabaseEnvironment({
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: {
          orgId: "org-dev",
          projectId: "proj-dev",
          branch: "production",
          filePath: "/tmp/.neon",
        },
        env: {
          ACE_EXPECTED_NEON_PROJECT_ID: "proj-different",
        },
      }),
    /disagrees with ACE_EXPECTED_NEON_PROJECT_ID/,
  );

  assert.throws(
    () =>
      validateDatabaseEnvironment({
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: {
          ACE_EXPECTED_DB_ENDPOINT: "ep-expected",
        },
      }),
    /Database endpoint safety check failed: expected "ep-expected", got "ep-dev-endpoint"/,
  );

  assert.throws(
    () =>
      validateDatabaseEnvironment({
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: {
          ACE_EXPECTED_NEON_PROJECT_ID: "proj-dev",
        },
        liveIdentity: {
          databaseName: "neondb",
          neonProjectId: "proj-wrong-live",
          neonBranchId: "br-123",
        },
      }),
    /Live Neon project mismatch/,
  );
});

test("assertDatabaseOperationAllowed enforces dev vs production isolation policy", () => {
  const devEnv = {
    NODE_ENV: "development",
    ACE_DB_ENV: "development",
    ACE_EXPECTED_NEON_PROJECT_ID: "proj-dev",
    ACE_EXPECTED_DB_ENDPOINT: "ep-dev-endpoint",
  };
  const liveDev = {
    databaseName: "neondb",
    neonProjectId: "proj-dev",
    neonBranchId: "br-dev",
  };

  // Dev allows local app and reviewed migrations; remote experimental push requires explicit opt-in
  assert.doesNotThrow(() =>
    assertDatabaseOperationAllowed("local_dev_app", {
      databaseUrl: DEV_POOLED,
      unpooledUrl: DEV_DIRECT,
      linkedContext: null,
      env: devEnv,
      liveIdentity: liveDev,
    }),
  );
  assert.throws(
    () =>
      assertDatabaseOperationAllowed("experimental_schema_push", {
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: devEnv,
        liveIdentity: liveDev,
      }),
    /ACE_ALLOW_EXPERIMENTAL_PUSH=true/,
  );
  assert.doesNotThrow(() =>
    assertDatabaseOperationAllowed("experimental_schema_push", {
      databaseUrl: DEV_POOLED,
      unpooledUrl: DEV_DIRECT,
      linkedContext: null,
      env: { ...devEnv, ACE_ALLOW_EXPERIMENTAL_PUSH: "true" },
      liveIdentity: liveDev,
    }),
  );
  assert.doesNotThrow(() =>
    assertDatabaseOperationAllowed("experimental_schema_push", {
      databaseUrl: "postgresql://attendance:attendance@localhost:5432/attendance",
      unpooledUrl: "postgresql://attendance:attendance@localhost:5432/attendance",
      linkedContext: null,
      env: { NODE_ENV: "development", ACE_DB_ENV: "development" },
    }),
  );

  // Remote dev database requires explicit ACE_ALLOW_DB_SEED=true for synthetic seeding
  assert.throws(
    () =>
      assertDatabaseOperationAllowed("synthetic_seed", {
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: devEnv,
        liveIdentity: liveDev,
      }),
    /Refusing to run seed against a remote PostgreSQL target/,
  );

  assert.doesNotThrow(() =>
    assertDatabaseOperationAllowed("synthetic_seed", {
      databaseUrl: DEV_POOLED,
      unpooledUrl: DEV_DIRECT,
      linkedContext: null,
      env: { ...devEnv, ACE_ALLOW_DB_SEED: "true" },
      liveIdentity: liveDev,
    }),
  );

  // Institutional import is strictly prohibited against development database
  assert.throws(
    () =>
      assertDatabaseOperationAllowed("institutional_import", {
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: { ...devEnv, ACE_ALLOW_INSTITUTIONAL_IMPORT: "YES" },
        liveIdentity: liveDev,
      }),
    /institutional records must never be imported into a development database/,
  );

  // Note: NEON_BRANCH="production" label alone does not falsely block dev, while prod flags DO block
  const prodEnv = {
    NODE_ENV: "production",
    ATTENDANCE_POC_MODE: "false",
    ACE_DB_ENV: "production",
  };
  for (const op of [
    "local_dev_app",
    "experimental_sql",
    "synthetic_seed",
    "integration_test",
    "experimental_schema_push",
  ]) {
    assert.throws(
      () =>
        assertDatabaseOperationAllowed(op, {
          databaseUrl: DEV_POOLED,
          unpooledUrl: DEV_DIRECT,
          linkedContext: null,
          env: prodEnv,
        }),
      /Prohibited operation/,
    );
  }

  // Production migration requires explicit approval
  assert.throws(
    () =>
      assertDatabaseOperationAllowed("reviewed_migration", {
        databaseUrl: DEV_POOLED,
        unpooledUrl: DEV_DIRECT,
        linkedContext: null,
        env: prodEnv,
      }),
    /ACE_ALLOW_PROD_MIGRATION=YES/,
  );

  assert.doesNotThrow(() =>
    assertDatabaseOperationAllowed("reviewed_migration", {
      databaseUrl: DEV_POOLED,
      unpooledUrl: DEV_DIRECT,
      linkedContext: null,
      env: { ...prodEnv, ACE_ALLOW_PROD_MIGRATION: "YES" },
    }),
  );

  // Destructive operations always require explicit confirmation
  assert.throws(
    () =>
      assertDatabaseOperationAllowed("destructive", {
        databaseUrl: DEV_POOLED,
        linkedContext: null,
        env: devEnv,
      }),
    /ACE_CONFIRM_DESTRUCTIVE=YES/,
  );
});
