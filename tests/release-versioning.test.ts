// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  computeNextVersion,
  updateRepositoryVersion,
} from "../scripts/release/bump-version.mjs";
import {
  checkRepositoryVersions,
  isValidSemVer,
} from "../scripts/release/check-version.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createTempVersionWorkspace(options = {}) {
  const {
    rootVersion = "0.1.0",
    webVersion = "0.1.0",
    lockVersion = "0.1.0",
    lockRootPackageVersion = "0.1.0",
  } = options;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "att-ver-test-"));
  fs.mkdirSync(path.join(dir, "apps/web"), { recursive: true });

  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "ace-monorepo", version: rootVersion }, null, 2),
  );
  fs.writeFileSync(
    path.join(dir, "apps/web/package.json"),
    JSON.stringify(
      {
        name: "@ace/web",
        version: webVersion,
        dependencies: { next: "16.4.5" },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(dir, "apps/web/package-lock.json"),
    JSON.stringify(
      {
        name: "@ace/web",
        version: lockVersion,
        lockfileVersion: 3,
        packages: {
          "": {
            name: "@ace/web",
            version: lockRootPackageVersion,
            dependencies: { next: "16.4.5" },
          },
          "node_modules/next": { version: "16.4.5" },
        },
      },
      null,
      2,
    ),
  );

  return dir;
}

test("SemVer validation and increment rules reset lower-order components cleanly", () => {
  assert.equal(isValidSemVer("0.1.0"), true);
  assert.equal(isValidSemVer("1.2.3-rc.1+build.4"), true);
  assert.equal(isValidSemVer("v0.1.0"), false);
  assert.equal(isValidSemVer("01.2.3"), false);

  assert.equal(computeNextVersion("0.1.0", "patch"), "0.1.1");
  assert.equal(computeNextVersion("0.1.0", "minor"), "0.2.0");
  assert.equal(computeNextVersion("0.1.0", "major"), "1.0.0");
  assert.equal(computeNextVersion("0.1.9", "minor"), "0.2.0");
  assert.equal(computeNextVersion("0.9.4", "major"), "1.0.0");
  assert.equal(computeNextVersion("0.1.0", "0.2.0-rc.1"), "0.2.0-rc.1");

  assert.throws(() => computeNextVersion("0.1.0", "invalid"), /Invalid version/);
});

test("version tooling detects inconsistent manifests cleanly", () => {
  const dir = createTempVersionWorkspace({
    rootVersion: "0.1.0",
    webVersion: "0.0.9",
  });
  try {
    const check = checkRepositoryVersions(dir);
    assert.equal(check.ok, false);
    assert.equal(
      check.errors.some((e) => e.includes("apps/web/package.json version (0.0.9)")),
      true,
    );

    assert.throws(
      () => updateRepositoryVersion({ repoRoot: dir, targetSpec: "patch" }),
      /inconsistent repository state/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("version bump updates all synchronized manifests, preserves dependencies, and supports dry-run", () => {
  const dir = createTempVersionWorkspace();
  try {
    const dryRes = updateRepositoryVersion({
      repoRoot: dir,
      targetSpec: "minor",
      dryRun: true,
    });
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.previousVersion, "0.1.0");
    assert.equal(dryRes.nextVersion, "0.2.0");
    assert.equal(checkRepositoryVersions(dir).canonicalVersion, "0.1.0");

    // Apply via CLI against isolated temp directory
    const stdout = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, "scripts/release/bump-version.mjs"), "minor", "--root", dir],
      { encoding: "utf8" },
    );
    assert.match(stdout, /0\.1\.0 -> 0\.2\.0/);

    const postCheck = checkRepositoryVersions(dir);
    assert.equal(postCheck.ok, true);
    assert.equal(postCheck.canonicalVersion, "0.2.0");

    // Ensure dependency versions remained intact
    const webPkg = JSON.parse(
      fs.readFileSync(path.join(dir, "apps/web/package.json"), "utf8"),
    );
    const lock = JSON.parse(
      fs.readFileSync(path.join(dir, "apps/web/package-lock.json"), "utf8"),
    );
    assert.equal(webPkg.dependencies.next, "16.4.5");
    assert.equal(lock.packages["node_modules/next"].version, "16.4.5");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("actual repository manifests pass strict version synchronization check", () => {
  const res = checkRepositoryVersions(REPO_ROOT);
  assert.equal(res.ok, true, res.errors.join("; "));
  assert.equal(res.canonicalVersion, "0.1.0");
});
