// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { defineConfig } from "drizzle-kit";
import {
  assertDatabaseOperationAllowed,
  validateDatabaseEnvironment,
} from "./src/db/env-guard";
import { resolvePostgresCliTarget } from "./src/db/storage-mode";

const OFFLINE_DRIZZLE_COMMANDS = new Set(["generate", "check", "export"]);
const argv = process.argv.map((arg) => arg.toLowerCase());
const isOfflineCommand = argv.some((arg) => OFFLINE_DRIZZLE_COMMANDS.has(arg));

let dbUrl = "postgresql://ace:ace@localhost:5432/ace";

if (!isOfflineCommand) {
  if (
    argv.includes("push") ||
    argv.includes("migrate") ||
    argv.includes("drop") ||
    argv.includes("studio") ||
    argv.includes("introspect")
  ) {
    const cliTarget = resolvePostgresCliTarget(process.env);
    dbUrl = cliTarget.connectionUrl;
    const validationOptions = {
      databaseUrl: cliTarget.pooledUrl ?? cliTarget.connectionUrl,
      unpooledUrl: cliTarget.unpooledUrl ?? cliTarget.connectionUrl,
      env: process.env,
    };
    if (argv.includes("push")) {
      assertDatabaseOperationAllowed("experimental_schema_push", validationOptions);
    } else if (argv.includes("migrate")) {
      assertDatabaseOperationAllowed("reviewed_migration", validationOptions);
    } else if (argv.includes("drop")) {
      assertDatabaseOperationAllowed("destructive", validationOptions);
    } else {
      validateDatabaseEnvironment(validationOptions);
    }
  } else if (process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL) {
    dbUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL!;
    validateDatabaseEnvironment({
      databaseUrl: process.env.DATABASE_URL ?? dbUrl,
      unpooledUrl: process.env.DATABASE_URL_UNPOOLED,
      env: process.env,
    });
  }
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: dbUrl,
  },
});

