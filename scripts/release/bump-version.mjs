// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkRepositoryVersions,
  getVersionTargets,
  isValidSemVer,
  parseSemVer,
} from "./check-version.mjs";

const BUMP_KINDS = new Set(["patch", "minor", "major"]);

export function computeNextVersion(currentVersion, targetSpec) {
  const parsedCurrent = parseSemVer(currentVersion);
  if (!parsedCurrent) {
    throw new Error(`Invalid current version: ${JSON.stringify(currentVersion)}`);
  }

  if (BUMP_KINDS.has(targetSpec)) {
    switch (targetSpec) {
      case "major":
        return `${parsedCurrent.major + 1}.0.0`;
      case "minor":
        return `${parsedCurrent.major}.${parsedCurrent.minor + 1}.0`;
      case "patch":
        return `${parsedCurrent.major}.${parsedCurrent.minor}.${parsedCurrent.patch + 1}`;
    }
  }

  if (isValidSemVer(targetSpec)) {
    return targetSpec.trim();
  }

  throw new Error(
    `Invalid version increment "${targetSpec}". Expected patch, minor, major, or an explicit SemVer 2.0.0 string.`,
  );
}

/**
 * Prepares serialized JSON updates in memory first so invalid files fail
 * before touching disk, and rolls back if any write fails mid-flight.
 */
export function updateRepositoryVersion({
  repoRoot,
  targetSpec,
  dryRun = false,
}) {
  const precheck = checkRepositoryVersions(repoRoot);
  if (!precheck.ok) {
    throw new Error(
      `Cannot bump version from an inconsistent repository state:\n${precheck.errors.join("\n")}`,
    );
  }

  const currentVersion = precheck.canonicalVersion;
  const nextVersion = computeNextVersion(currentVersion, targetSpec);
  const targets = getVersionTargets(repoRoot);

  const originals = new Map();
  const stagedWrites = new Map();

  for (const filePath of [
    targets.rootPackage,
    targets.webPackage,
    targets.webLockfile,
  ]) {
    const raw = fs.readFileSync(filePath, "utf8");
    originals.set(filePath, raw);
    const json = JSON.parse(raw);
    json.version = nextVersion;
    if (filePath === targets.webLockfile && json.packages?.[""]) {
      json.packages[""].version = nextVersion;
    }
    stagedWrites.set(filePath, `${JSON.stringify(json, null, 2)}\n`);
  }

  if (dryRun) {
    return {
      dryRun: true,
      previousVersion: currentVersion,
      nextVersion,
      updatedFiles: [...stagedWrites.keys()],
    };
  }

  try {
    for (const [filePath, nextContent] of stagedWrites.entries()) {
      const tmpPath = `${filePath}.tmp-${process.pid}`;
      fs.writeFileSync(tmpPath, nextContent, "utf8");
      fs.renameSync(tmpPath, filePath);
    }
  } catch (err) {
    // Roll back any already-updated files so partial version skew cannot persist.
    for (const [filePath, origContent] of originals.entries()) {
      const tmpPath = `${filePath}.tmp-${process.pid}`;
      if (fs.existsSync(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
      }
      fs.writeFileSync(filePath, origContent, "utf8");
    }
    throw err;
  }

  const postcheck = checkRepositoryVersions(repoRoot);
  if (!postcheck.ok) {
    for (const [filePath, origContent] of originals.entries()) {
      fs.writeFileSync(filePath, origContent, "utf8");
    }
    throw new Error(
      `Post-write version check failed:\n${postcheck.errors.join("\n")}`,
    );
  }

  return {
    dryRun: false,
    previousVersion: currentVersion,
    nextVersion,
    updatedFiles: [...stagedWrites.keys()],
  };
}

function main() {
  const args = process.argv.slice(2);
  let targetSpec = null;
  let dryRun = false;
  let repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run" || arg === "-n") {
      dryRun = true;
    } else if (arg === "--root" && args[i + 1]) {
      repoRoot = path.resolve(args[++i]);
    } else if (!arg.startsWith("-") && !targetSpec) {
      targetSpec = arg;
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (!targetSpec) {
    console.error(
      "Usage: node scripts/release/bump-version.mjs <patch|minor|major|SEMVER> [--dry-run]",
    );
    process.exit(1);
  }

  try {
    const result = updateRepositoryVersion({ repoRoot, targetSpec, dryRun });
    const modePrefix = result.dryRun ? "[dry-run] " : "";
    console.log(
      `${modePrefix}Version transition: ${result.previousVersion} -> ${result.nextVersion}`,
    );
    for (const file of result.updatedFiles) {
      console.log(`  ${modePrefix}target: ${path.relative(repoRoot, file)}`);
    }
    if (!result.dryRun) {
      console.log(
        "Reminder: review CHANGELOG.md before staging a deliberate release commit or tag.",
      );
    }
  } catch (err) {
    console.error(`Version update FAILED: ${err.message}`);
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
