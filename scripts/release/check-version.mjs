// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

export function parseSemVer(version) {
  if (typeof version !== "string") return null;
  const match = SEMVER_REGEX.exec(version.trim());
  if (!match) return null;
  return {
    raw: version.trim(),
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
    build: match[5] ?? null,
  };
}

export function isValidSemVer(version) {
  return parseSemVer(version) !== null;
}

export function getVersionTargets(repoRoot) {
  return {
    rootPackage: path.join(repoRoot, "package.json"),
    webPackage: path.join(repoRoot, "apps/web/package.json"),
    webLockfile: path.join(repoRoot, "apps/web/package-lock.json"),
  };
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Required version manifest not found: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

/**
 * Verifies canonical product version alignment across root package.json,
 * apps/web/package.json, and apps/web/package-lock.json.
 */
export function checkRepositoryVersions(repoRoot) {
  const targets = getVersionTargets(repoRoot);
  const rootPkg = readJsonFile(targets.rootPackage);
  const webPkg = readJsonFile(targets.webPackage);
  const webLock = readJsonFile(targets.webLockfile);

  const entries = [
    { label: "package.json", path: targets.rootPackage, version: rootPkg.version },
    {
      label: "apps/web/package.json",
      path: targets.webPackage,
      version: webPkg.version,
    },
    {
      label: "apps/web/package-lock.json (version)",
      path: targets.webLockfile,
      version: webLock.version,
    },
    {
      label: 'apps/web/package-lock.json (packages[""].version)',
      path: targets.webLockfile,
      version: webLock.packages?.[""]?.version,
    },
  ];

  const canonical = rootPkg.version;
  const errors = [];

  if (!isValidSemVer(canonical)) {
    errors.push(
      `Canonical version in package.json is not valid SemVer 2.0.0: ${JSON.stringify(canonical)}`,
    );
  }

  for (const entry of entries) {
    if (!isValidSemVer(entry.version)) {
      errors.push(
        `${entry.label} has invalid SemVer version: ${JSON.stringify(entry.version)}`,
      );
      continue;
    }
    if (isValidSemVer(canonical) && entry.version !== canonical) {
      errors.push(
        `${entry.label} version (${entry.version}) does not match canonical package.json version (${canonical}).`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    canonicalVersion: canonical,
    entries,
    errors,
  };
}

function main() {
  const args = process.argv.slice(2);
  let repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const rootIdx = args.indexOf("--root");
  if (rootIdx !== -1 && args[rootIdx + 1]) {
    repoRoot = path.resolve(args[rootIdx + 1]);
  }

  const result = checkRepositoryVersions(repoRoot);
  if (!result.ok) {
    console.error("Version check FAILED:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`Version check OK: v${result.canonicalVersion} across ${result.entries.length} metadata entries.`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
