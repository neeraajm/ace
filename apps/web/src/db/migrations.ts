// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { parseDatabaseEndpointInfo } from "./env-guard";

/**
 * Dedicated signed 32/64-bit PostgreSQL advisory lock key used to serialize
 * concurrent ACE schema migrations targeting the same database.
 */
export const ACE_MIGRATION_LOCK_ID = 734201911;

const JournalEntrySchema = z.object({
  idx: z.number().int().nonnegative(),
  version: z.string().min(1),
  when: z.number().int().positive(),
  tag: z.string().min(1),
  breakpoints: z.boolean().optional(),
});

const DrizzleJournalSchema = z.object({
  version: z.string().min(1),
  dialect: z.literal("postgresql"),
  entries: z.array(JournalEntrySchema).min(1).max(10_000),
});

export type DrizzleJournal = z.infer<typeof DrizzleJournalSchema>;

export interface MigrationFileDescriptor {
  idx: number;
  tag: string;
  when: number;
  sqlFileName: string;
  snapshotFileName: string;
  sha256: string;
  sizeBytes: number;
}

export interface MigrationArtifactSummary {
  migrationsDir: string;
  journalVersion: string;
  dialect: "postgresql";
  count: number;
  latestTag: string;
  latestWhen: number;
  latestSha256: string;
  entries: MigrationFileDescriptor[];
}

const DISALLOWED_MIGRATION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "PostgreSQL connection URI", regex: /postgres(?:ql)?:\/\/[^\s'"]+/i },
  { label: "Neon host literal", regex: /\b[\w.-]+\.(?:aws\.)?neon\.tech\b/i },
  { label: "Neon project identifier literal", regex: /\bep-[a-z0-9]{6,}\b/i },
  { label: "Hardcoded sample password literal", regex: /demo[-_]?pass(?:word)?@\d+/i },
];

export function getDefaultMigrationsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(/*turbopackIgnore: true*/ here, "../../drizzle");
}

export function getDefaultSchemaPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(/*turbopackIgnore: true*/ here, "./schema.ts");
}

export function getWebAppRootDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(/*turbopackIgnore: true*/ here, "../..");
}

function padIdx(idx: number): string {
  return String(idx).padStart(4, "0");
}

/**
 * Validates committed Drizzle SQL migrations and metadata snapshots offline:
 * - Parses meta/_journal.json cleanly (version, dialect = postgresql, non-empty)
 * - Enforces strictly sequential indices (0..N-1) and monotonically increasing `when`
 * - Confirms every journaled SQL migration and snapshot JSON file exists & is non-empty
 * - Rejects orphaned .sql files outside _journal.json
 * - Rejects embedded connection strings, hostnames, or credential literals
 */
export function verifyMigrationArtifacts(
  migrationsDir: string = getDefaultMigrationsDir()
): MigrationArtifactSummary {
  const resolvedDir = path.resolve(/*turbopackIgnore: true*/ migrationsDir);
  if (
    !fs.existsSync(/*turbopackIgnore: true*/ resolvedDir) ||
    !fs.statSync(/*turbopackIgnore: true*/ resolvedDir).isDirectory()
  ) {
    throw new Error(`Migrations directory does not exist: ${resolvedDir}`);
  }

  const journalPath = path.join(/*turbopackIgnore: true*/ resolvedDir, "meta", "_journal.json");
  if (!fs.existsSync(/*turbopackIgnore: true*/ journalPath)) {
    throw new Error(`Missing Drizzle migration journal at ${journalPath}`);
  }

  let rawJournal: unknown;
  try {
    rawJournal = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ journalPath, "utf8"));
  } catch (err) {
    throw new Error(
      `Invalid JSON in Drizzle migration journal (${journalPath}): ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  const parsedJournal = DrizzleJournalSchema.safeParse(rawJournal);
  if (!parsedJournal.success) {
    throw new Error(
      `Malformed Drizzle migration journal (${journalPath}): ${parsedJournal.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`
    );
  }

  const journal = parsedJournal.data;
  const seenTags = new Set<string>();
  const expectedSqlFiles = new Set<string>();
  const entries: MigrationFileDescriptor[] = [];

  for (let i = 0; i < journal.entries.length; i++) {
    const entry = journal.entries[i];
    if (entry.idx !== i) {
      throw new Error(
        `Non-sequential migration index in _journal.json: expected idx=${i}, found idx=${entry.idx} (${entry.tag}).`
      );
    }
    if (i > 0 && entry.when <= journal.entries[i - 1].when) {
      throw new Error(
        `Non-monotonic migration timestamp in _journal.json: ${entry.tag} (when=${entry.when}) must exceed ${journal.entries[i - 1].tag} (when=${journal.entries[i - 1].when}).`
      );
    }
    if (seenTags.has(entry.tag)) {
      throw new Error(`Duplicate migration tag in _journal.json: ${entry.tag}`);
    }
    seenTags.add(entry.tag);

    const sqlFileName = `${entry.tag}.sql`;
    const sqlPath = path.join(/*turbopackIgnore: true*/ resolvedDir, sqlFileName);
    if (!fs.existsSync(/*turbopackIgnore: true*/ sqlPath)) {
      throw new Error(`Missing SQL migration file referenced by journal: ${sqlFileName}`);
    }

    const sqlText = fs.readFileSync(/*turbopackIgnore: true*/ sqlPath, "utf8");
    if (sqlText.trim().length === 0) {
      throw new Error(`Migration SQL file is empty: ${sqlFileName}`);
    }

    for (const guard of DISALLOWED_MIGRATION_PATTERNS) {
      if (guard.regex.test(sqlText)) {
        throw new Error(
          `Migration SQL ${sqlFileName} contains disallowed pattern (${guard.label}).`
        );
      }
    }

    const snapshotFileName = `${padIdx(entry.idx)}_snapshot.json`;
    const snapshotPath = path.join(
      /*turbopackIgnore: true*/ resolvedDir,
      "meta",
      snapshotFileName
    );
    if (!fs.existsSync(/*turbopackIgnore: true*/ snapshotPath)) {
      throw new Error(
        `Missing schema snapshot file referenced by journal: meta/${snapshotFileName}`
      );
    }

    let snapshotParsed: { dialect?: unknown; tables?: unknown };
    try {
      snapshotParsed = JSON.parse(
        fs.readFileSync(/*turbopackIgnore: true*/ snapshotPath, "utf8")
      ) as { dialect?: unknown; tables?: unknown };
    } catch (err) {
      throw new Error(
        `Corrupt JSON in schema snapshot meta/${snapshotFileName}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }

    if (
      snapshotParsed.dialect !== "postgresql" ||
      !snapshotParsed.tables ||
      typeof snapshotParsed.tables !== "object"
    ) {
      throw new Error(
        `Invalid PostgreSQL schema snapshot structure in meta/${snapshotFileName}.`
      );
    }

    const sha256 = crypto.createHash("sha256").update(sqlText).digest("hex");
    expectedSqlFiles.add(sqlFileName);
    entries.push({
      idx: entry.idx,
      tag: entry.tag,
      when: entry.when,
      sqlFileName,
      snapshotFileName,
      sha256,
      sizeBytes: Buffer.byteLength(sqlText, "utf8"),
    });
  }

  const diskSqlFiles = fs
    .readdirSync(/*turbopackIgnore: true*/ resolvedDir)
    .filter((name) => name.endsWith(".sql"));

  const extraSqlFiles = diskSqlFiles.filter((name) => !expectedSqlFiles.has(name));
  if (extraSqlFiles.length > 0) {
    throw new Error(
      `Found unjournaled .sql file(s) in migrations directory: ${extraSqlFiles.join(", ")}`
    );
  }

  const latest = entries[entries.length - 1];
  return {
    migrationsDir: resolvedDir,
    journalVersion: journal.version,
    dialect: journal.dialect,
    count: entries.length,
    latestTag: latest.tag,
    latestWhen: latest.when,
    latestSha256: latest.sha256,
    entries,
  };
}

/**
 * Produces a credential-free target classification suitable for safe operator logs.
 */
export function describeSafeMigrationTarget(connectionUrl: string): {
  targetKind: "localhost" | "neon_postgres" | "external_postgres";
  connectionMode: "direct" | "pooled";
} {
  const info = parseDatabaseEndpointInfo(connectionUrl);
  return {
    targetKind: info.isLocalhost
      ? "localhost"
      : info.isNeonHost
        ? "neon_postgres"
        : "external_postgres",
    connectionMode: info.isPooled ? "pooled" : "direct",
  };
}
