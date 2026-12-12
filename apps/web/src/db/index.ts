// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { validateDatabaseEnvironment } from "./env-guard";
import * as schema from "./schema";

let cachedUrl: string | null = null;
let cachedClient: ReturnType<typeof postgres> | null = null;
let cachedDb: ReturnType<typeof drizzle<typeof schema>> | null = null;

function resolvePgPoolMax(): number {
  const parsed = Number(process.env.ACE_PG_POOL_MAX);
  if (Number.isInteger(parsed) && parsed >= 2 && parsed <= 25) {
    return parsed;
  }
  return 10;
}

function ensurePostgresClient(): ReturnType<typeof postgres> | null {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return null;
  }
  validateDatabaseEnvironment({
    databaseUrl: url,
    unpooledUrl: process.env.DATABASE_URL_UNPOOLED,
    env: process.env,
  });
  if (!cachedClient || !cachedDb || cachedUrl !== url) {
    if (cachedClient) {
      void cachedClient.end({ timeout: 2 }).catch(() => undefined);
    }
    const client = postgres(url, {
      max: resolvePgPoolMax(),
      idle_timeout: 20,
      connect_timeout: 10,
    });
    cachedClient = client;
    cachedDb = drizzle(client, { schema });
    cachedUrl = url;
  }
  return cachedClient;
}

export function getDb() {
  ensurePostgresClient();
  return cachedDb;
}

/**
 * Returns the shared pooled postgres.js client only when the caller targets
 * the active `DATABASE_URL` configured in this process environment.
 */
export function getSharedSqlClientIfMatching(
  databaseUrl: string
): ReturnType<typeof postgres> | null {
  if (!process.env.DATABASE_URL || process.env.DATABASE_URL !== databaseUrl) {
    return null;
  }
  return ensurePostgresClient();
}

export async function closeDb(): Promise<void> {
  const client = cachedClient;
  cachedClient = null;
  cachedDb = null;
  cachedUrl = null;
  if (client) {
    await client.end({ timeout: 5 });
  }
}

