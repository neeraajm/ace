// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  getDefaultMigrationsDir,
  getDefaultSchemaPath,
  getWebAppRootDir,
  type MigrationArtifactSummary,
  verifyMigrationArtifacts,
} from "./migrations";

export interface MigrationCheckOptions {
  migrationsDir?: string;
  schemaPath?: string;
  skipDrizzleCheck?: boolean;
  skipDriftCheck?: boolean;
}

export interface MigrationCheckResult {
  summary: MigrationArtifactSummary;
  drizzleCheckPassed: boolean;
  driftCheckPassed: boolean;
}

function getDrizzleKitBinPath(): string {
  const webRoot = getWebAppRootDir();
  const binName = process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit";
  const candidate = path.join(webRoot, "node_modules", ".bin", binName);
  if (!fs.existsSync(candidate)) {
    throw new Error(`drizzle-kit CLI binary not found at ${candidate}`);
  }
  return candidate;
}

function copyDirectoryRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function sanitizeCliEnv(): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  delete clean.DATABASE_URL;
  delete clean.DATABASE_URL_UNPOOLED;
  return clean;
}

function toRelativeFromWebRoot(targetPath: string): string {
  return path.relative(getWebAppRootDir(), path.resolve(targetPath)) || ".";
}

/**
 * Verifies committed Drizzle migration history consistency via `drizzle-kit check`
 * completely offline without connecting to PostgreSQL.
 */
export function runNativeDrizzleCheck(
  migrationsDir: string = getDefaultMigrationsDir()
): void {
  const drizzleKit = getDrizzleKitBinPath();
  const relOut = toRelativeFromWebRoot(migrationsDir);
  execFileSync(
    drizzleKit,
    ["check", "--dialect=postgresql", `--out=${relOut}`],
    {
      cwd: getWebAppRootDir(),
      env: sanitizeCliEnv(),
      stdio: "pipe",
      encoding: "utf8",
    }
  );
}

/**
 * Detects schema drift between the TypeScript schema (`schema.ts`) and committed
 * Drizzle migration snapshots without modifying files inside the repository.
 */
export function detectDrizzleSchemaDrift(options?: {
  migrationsDir?: string;
  schemaPath?: string;
}): void {
  const migrationsDir = path.resolve(options?.migrationsDir ?? getDefaultMigrationsDir());
  const schemaPath = path.resolve(options?.schemaPath ?? getDefaultSchemaPath());

  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Canonical Drizzle schema file not found: ${schemaPath}`);
  }

  const baselineSummary = verifyMigrationArtifacts(migrationsDir);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ace-drizzle-drift-"));

  try {
    const tmpOut = path.join(tmpDir, "drizzle");
    copyDirectoryRecursive(migrationsDir, tmpOut);

    const drizzleKit = getDrizzleKitBinPath();
    const env = sanitizeCliEnv();
    const webNodeModules = path.join(getWebAppRootDir(), "node_modules");
    env.NODE_PATH = env.NODE_PATH
      ? `${webNodeModules}${path.delimiter}${env.NODE_PATH}`
      : webNodeModules;

    const stdout = execFileSync(
      drizzleKit,
      [
        "generate",
        "--dialect=postgresql",
        `--schema=${toRelativeFromWebRoot(schemaPath)}`,
        `--out=${toRelativeFromWebRoot(tmpOut)}`,
        "--name=drift_probe",
      ],
      {
        cwd: getWebAppRootDir(),
        env,
        stdio: "pipe",
        encoding: "utf8",
      }
    );

    const postSummary = verifyMigrationArtifacts(tmpOut);
    if (postSummary.count !== baselineSummary.count) {
      const added = postSummary.entries
        .slice(baselineSummary.count)
        .map((e) => e.sqlFileName)
        .join(", ");
      throw new Error(
        `Schema drift detected: ${schemaPath} contains changes not captured in ${migrationsDir} (would generate ${added}). Run "npm run db:generate" intentionally and review the resulting SQL migration.`
      );
    }

    if (!/No schema changes, nothing to migrate/i.test(stdout)) {
      throw new Error(
        `Schema drift check did not confirm "No schema changes, nothing to migrate" cleanly:\n${stdout}`
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function runMigrationConsistencyCheck(
  options: MigrationCheckOptions = {}
): MigrationCheckResult {
  const migrationsDir = path.resolve(options.migrationsDir ?? getDefaultMigrationsDir());
  const schemaPath = path.resolve(options.schemaPath ?? getDefaultSchemaPath());

  const summary = verifyMigrationArtifacts(migrationsDir);

  if (!options.skipDrizzleCheck) {
    runNativeDrizzleCheck(migrationsDir);
  }

  if (!options.skipDriftCheck) {
    detectDrizzleSchemaDrift({ migrationsDir, schemaPath });
  }

  return {
    summary,
    drizzleCheckPassed: !options.skipDrizzleCheck,
    driftCheckPassed: !options.skipDriftCheck,
  };
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const args = new Set(process.argv.slice(2));
  try {
    const res = runMigrationConsistencyCheck({
      skipDrizzleCheck: args.has("--no-native-check"),
      skipDriftCheck: args.has("--no-drift"),
    });
    console.log("ACE database migration consistency check PASSED:", {
      migrations: res.summary.count,
      latestTag: res.summary.latestTag,
      dialect: res.summary.dialect,
      nativeCheck: res.drizzleCheckPassed,
      schemaDriftCheck: res.driftCheckPassed,
    });
    process.exit(0);
  } catch (err) {
    console.error(
      "ACE database migration consistency check FAILED:",
      err instanceof Error ? err.message : String(err)
    );
    process.exit(1);
  }
}
