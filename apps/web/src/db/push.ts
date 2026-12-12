// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { verifyLiveDatabaseTarget } from "./env-guard";
import { describeSafeMigrationTarget, getWebAppRootDir } from "./migrations";
import { resolvePostgresCliTarget } from "./storage-mode";

/**
 * Explicitly guarded experimental schema push runner (`db:push`).
 * Strictly prohibits production targets and unapproved remote targets, requiring
 * PostgreSQL storage mode and live target identity verification first.
 */
export async function runGuardedExperimentalPush(
  extraArgs: readonly string[] = [],
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const cliTarget = resolvePostgresCliTarget(env);
  const safeTarget = describeSafeMigrationTarget(cliTarget.connectionUrl);

  await verifyLiveDatabaseTarget("experimental_schema_push", {
    databaseUrl: cliTarget.pooledUrl ?? cliTarget.connectionUrl,
    unpooledUrl: cliTarget.unpooledUrl ?? cliTarget.connectionUrl,
    env,
  });

  console.log(
    `Executing experimental schema push (target=${safeTarget.targetKind}, mode=${safeTarget.connectionMode}). Note: production deployments must use reviewed migrations (db:migrate).`
  );

  const webRoot = getWebAppRootDir();
  const binName = process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit";
  const drizzleKit = path.join(webRoot, "node_modules", ".bin", binName);
  if (!fs.existsSync(drizzleKit)) {
    throw new Error(`drizzle-kit CLI binary not found at ${drizzleKit}`);
  }

  execFileSync(drizzleKit, ["push", ...extraArgs], {
    cwd: webRoot,
    env,
    stdio: "inherit",
  });
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  runGuardedExperimentalPush(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(
        "ACE experimental schema push blocked or failed:",
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    });
}
