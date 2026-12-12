// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import { importWorkspaceStateToPostgres } from "@/server/datasets/pg-importer";
import { buildDemoWorkspaceState } from "@/server/fixtures/seed-data";

export async function seedDatabase(): Promise<{ seeded: boolean; users: number }> {
  const appEnv = process.env.ACE_APP_ENV?.trim().toLowerCase() ?? "";
  if (
    process.env.ATTENDANCE_POC_MODE === "false" ||
    process.env.ACE_DB_ENV?.trim().toLowerCase() === "production" ||
    appEnv === "production" ||
    appEnv === "preview"
  ) {
    throw new Error(
      "Refusing to run synthetic demo seed in preview/production runtime or when ATTENDANCE_POC_MODE=false / ACE_DB_ENV=production. Use db:import:institution for institutional onboarding."
    );
  }

  const state = buildDemoWorkspaceState();
  const result = await importWorkspaceStateToPostgres(state, {
    operation: "synthetic_seed",
    includeSampleSessions: true,
  });

  return { seeded: result.seeded, users: result.users };
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("seed.ts") || process.argv[1].endsWith("seed.js"));

if (isCli) {
  seedDatabase()
    .then((res) => {
      console.log(
        `ACE Demo database seed completed (seeded=${res.seeded}, users=${res.users}).`
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error("Failed to seed ACE demo database:", err);
      process.exit(1);
    });
}
