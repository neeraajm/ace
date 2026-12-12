// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadWorkspaceFromDatasetJson } from "@/server/datasets/dataset-loader";
import type { ValidatedDatasetSummary } from "@/server/datasets/institution-dataset-schema";

export interface InstitutionCliOptions {
  datasetPath: string;
  validateOnly: boolean;
  generateTempPasswords: boolean;
  outCredentialsPath: string | null;
}

export function parseInstitutionCliArgs(argv: readonly string[]): InstitutionCliOptions {
  let datasetPath = "";
  let validateOnly = false;
  let generateTempPasswords = false;
  let outCredentialsPath: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--validate" || arg === "--dry-run") {
      validateOnly = true;
    } else if (arg === "--generate-temp-passwords") {
      generateTempPasswords = true;
    } else if (arg === "--out-credentials") {
      const next = argv[++i];
      if (!next) {
        throw new Error("--out-credentials requires a destination file path");
      }
      outCredentialsPath = next;
    } else if (!arg.startsWith("-")) {
      datasetPath = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!datasetPath) {
    throw new Error(
      "Usage: tsx src/db/import-institution.ts <dataset.json> [--validate] [--generate-temp-passwords --out-credentials <outside-repo-path>]"
    );
  }

  if (outCredentialsPath && !generateTempPasswords) {
    throw new Error(
      "--out-credentials requires --generate-temp-passwords to be set explicitly"
    );
  }

  return {
    datasetPath,
    validateOnly,
    generateTempPasswords,
    outCredentialsPath,
  };
}

function assertOutsideRepoPath(filePath: string): string {
  const resolved = path.resolve(filePath);
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), ".."),
    path.resolve(process.cwd(), "../.."),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, ".git")) ||
      fs.existsSync(path.join(dir, "LICENSE"))
    ) {
      const rel = path.relative(dir, resolved);
      if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) {
        throw new Error(
          `Refusing to write temporary credentials file inside the git repository (${resolved}). Specify a private path outside the repository.`
        );
      }
    }
  }
  return resolved;
}

export function validateInstitutionalDatasetFile(
  datasetPath: string,
  options: { generateTempPasswords?: boolean } = {}
): ValidatedDatasetSummary {
  const raw = fs.readFileSync(path.resolve(datasetPath), "utf8");
  const json = JSON.parse(raw) as unknown;
  const loaded = loadWorkspaceFromDatasetJson(json, {
    generateMissingPasswords: Boolean(options.generateTempPasswords),
  });
  return loaded.summary;
}

export async function runInstitutionalImportCli(argv: readonly string[]) {
  const opts = parseInstitutionCliArgs(argv);
  const resolvedDataset = path.resolve(opts.datasetPath);
  if (!fs.existsSync(resolvedDataset)) {
    throw new Error(`Dataset file not found: ${resolvedDataset}`);
  }

  const rawText = fs.readFileSync(resolvedDataset, "utf8");
  const rawJson = JSON.parse(rawText) as unknown;

  const loaded = loadWorkspaceFromDatasetJson(rawJson, {
    generateMissingPasswords: opts.generateTempPasswords,
  });

  if (opts.validateOnly) {
    console.log("ACE Institutional Dataset Validation Passed:", loaded.summary);
    return { validatedOnly: true, summary: loaded.summary };
  }

  let safeCredentialsPath: string | null = null;
  if (opts.generateTempPasswords) {
    if (!opts.outCredentialsPath) {
      throw new Error(
        "--generate-temp-passwords during live import requires --out-credentials <outside-repo-path>"
      );
    }
    safeCredentialsPath = assertOutsideRepoPath(opts.outCredentialsPath);
  }

  const { importWorkspaceStateToPostgres } = await import(
    "@/server/datasets/pg-importer"
  );

  const result = await importWorkspaceStateToPostgres(loaded.state, {
    operation: "institutional_import",
    includeSampleSessions: false,
  });

  if (safeCredentialsPath && loaded.generatedCredentials.length > 0) {
    fs.mkdirSync(path.dirname(safeCredentialsPath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      safeCredentialsPath,
      JSON.stringify(
        {
          generatedAtIso: new Date().toISOString(),
          institutionName: loaded.summary.institutionName,
          credentials: loaded.generatedCredentials,
        },
        null,
        2
      ) + "\n",
      { mode: 0o600 }
    );
    fs.chmodSync(safeCredentialsPath, 0o600);
  }

  console.log("ACE Institutional Import Completed:", {
    institutionName: loaded.summary.institutionName,
    classes: result.classes,
    users: result.users,
    students: result.students,
    subjects: result.subjects,
    timetableRules: result.timetableRules,
    calendarExceptions: result.calendarExceptions,
    generatedCredentialCount: loaded.generatedCredentials.length,
    credentialsFileWritten: Boolean(safeCredentialsPath && loaded.generatedCredentials.length > 0),
  });

  return { validatedOnly: false, summary: loaded.summary, result };
}

const isEntry =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntry) {
  runInstitutionalImportCli(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(
        "Institutional dataset command failed:",
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    });
}
