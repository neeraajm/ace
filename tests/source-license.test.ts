// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ACE_LICENSE_SPDX,
  resolveSourceCodeDisclosure,
  validateDeploymentSourceConfiguration,
} from "../apps/web/src/lib/legal/source-code.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("AGPL-3.0-only LICENSE, manifest fields, third-party notices, and SPDX headers are intact", () => {
  const rootLicensePath = path.join(REPO_ROOT, "LICENSE");
  assert.equal(fs.existsSync(rootLicensePath), true);
  const licenseText = fs.readFileSync(rootLicensePath, "utf8");
  assert.ok(licenseText.includes("GNU AFFERO GENERAL PUBLIC LICENSE"));
  assert.ok(licenseText.includes("Version 3, 19 November 2007"));
  assert.ok(licenseText.includes("Free Software Foundation, Inc."));
  assert.ok(licenseText.includes("13. Remote Network Interaction; Use with the GNU General Public License."));
  assert.equal(licenseText.trimEnd().split("\n").length, 661);

  const rootPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"),
  );
  const webPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "apps/web/package.json"), "utf8"),
  );
  const webLock = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "apps/web/package-lock.json"), "utf8"),
  );

  assert.equal(rootPkg.license, ACE_LICENSE_SPDX);
  assert.equal(rootPkg.private, true);
  assert.equal(webPkg.license, ACE_LICENSE_SPDX);
  assert.equal(webPkg.private, true);
  assert.equal(webLock.packages[""].license, ACE_LICENSE_SPDX);

  for (const rel of [
    "THIRD_PARTY_NOTICES.md",
    "docs/legal/LICENSING.md",
    "licenses/third-party/Apache-2.0.txt",
    "licenses/third-party/LGPL-3.0.txt",
    "licenses/third-party/OFL-1.1-Zalando-Sans-Expanded.txt",
    "licenses/third-party/CC-BY-4.0-caniuse-lite.txt",
  ]) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, rel)), true, `Missing ${rel}`);
  }

  // Verify third-party font copyright and license preservation
  const fontLicense = fs.readFileSync(
    path.join(REPO_ROOT, "licenses/third-party/OFL-1.1-Zalando-Sans-Expanded.txt"),
    "utf8",
  );
  assert.ok(fontLicense.includes("Zalando Sans Expanded Project Authors"));
  assert.ok(fontLicense.includes("SIL OPEN FONT LICENSE"));

  // First-party source code files preserve SPDX headers; institutional fixture JSON does not claim first-party copyright
  const sampleFirstParty = [
    "apps/web/src/app/login/page.tsx",
    "apps/web/src/features/profile/components/AboutAceDialog.tsx",
    "apps/web/src/lib/legal/source-code.ts",
    "apps/web/src/components/brand/SourceLicenseNotice.tsx",
    "scripts/release/check-version.mjs",
    "tests/source-license.test.ts",
  ];
  for (const rel of sampleFirstParty) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.ok(
      content.includes("SPDX-License-Identifier: AGPL-3.0-only"),
      `Missing SPDX header in ${rel}`,
    );
  }

  const fixtureText = fs.readFileSync(
    path.join(REPO_ROOT, "apps/web/src/server/fixtures/demo-college.json"),
    "utf8",
  );
  assert.equal(fixtureText.includes("SPDX-FileCopyrightText"), false);
  assert.equal(fixtureText.includes("ACE Demo College"), true);
});

test("resolveSourceCodeDisclosure handles valid URLs, version templates, unconfigured dev, and rejects unsafe values", () => {
  const unset = resolveSourceCodeDisclosure("", "0.1.0");
  assert.equal(unset.status, "unconfigured");
  assert.equal(unset.isConfigured, false);
  assert.equal(unset.href, null);

  const validHttps = resolveSourceCodeDisclosure(
    "https://git.university.edu/cs/ace/tree/v{version}",
    "0.1.0",
  );
  assert.equal(validHttps.status, "configured");
  assert.equal(validHttps.isConfigured, true);
  assert.equal(validHttps.href, "https://git.university.edu/cs/ace/tree/v0.1.0");

  const validLocalhost = resolveSourceCodeDisclosure("http://127.0.0.1:8080/ace-src.tar.gz", "0.1.0");
  assert.equal(validLocalhost.status, "configured");
  assert.equal(validLocalhost.isConfigured, true);

  for (const unsafeUrl of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://remote-campus.org/ace",
    "https://user:pass@github.com/org/ace",
    "https://github.com/org/ace?token=secret123",
    "https://github.com/your-org/ace",
    "https://example.com/ace",
    "not-a-url",
    "https://git.university.edu/ace/releases/v{version}", // test missing appVersion separately below
  ]) {
    if (unsafeUrl.includes("{version}")) continue;
    const res = resolveSourceCodeDisclosure(unsafeUrl, "0.1.0");
    assert.equal(res.status, "invalid", `Expected invalid for ${unsafeUrl}`);
    assert.equal(res.isConfigured, false);
    assert.equal(res.href, null);
  }

  const missingVersionForTemplate = resolveSourceCodeDisclosure(
    "https://git.university.edu/ace/releases/v{version}",
    "",
  );
  assert.equal(missingVersionForTemplate.status, "invalid");
  assert.equal(missingVersionForTemplate.isConfigured, false);
});

test("validateDeploymentSourceConfiguration enforces valid source URL in official production mode", () => {
  const devResult = validateDeploymentSourceConfiguration({
    NODE_ENV: "development",
    ATTENDANCE_POC_MODE: "true",
    NEXT_PUBLIC_SOURCE_CODE_URL: "",
    NEXT_PUBLIC_APP_VERSION: "0.1.0",
  });
  assert.equal(devResult.status, "unconfigured");

  assert.throws(
    () =>
      validateDeploymentSourceConfiguration({
        NODE_ENV: "development",
        NEXT_PUBLIC_SOURCE_CODE_URL: "javascript:void(0)",
      }),
    /Invalid NEXT_PUBLIC_SOURCE_CODE_URL/,
  );

  assert.throws(
    () =>
      validateDeploymentSourceConfiguration({
        NODE_ENV: "production",
        ATTENDANCE_POC_MODE: "false",
        NEXT_PUBLIC_SOURCE_CODE_URL: "",
        NEXT_PUBLIC_APP_VERSION: "0.1.0",
      }),
    /NEXT_PUBLIC_SOURCE_CODE_URL must be configured/,
  );

  const officialOk = validateDeploymentSourceConfiguration({
    NODE_ENV: "production",
    ATTENDANCE_POC_MODE: "false",
    NEXT_PUBLIC_SOURCE_CODE_URL: "https://git.university.edu/cs/ace/releases/tag/v{version}",
    NEXT_PUBLIC_APP_VERSION: "0.1.0",
  });
  assert.equal(officialOk.isConfigured, true);
  assert.equal(
    officialOk.href,
    "https://git.university.edu/cs/ace/releases/tag/v0.1.0",
  );
});
