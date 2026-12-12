// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const LOADER_SYM = Symbol.for("ace.postgres.tsLoaderRegistered");
export const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
export const WEB_SRC_DIR = path.join(REPO_ROOT, "apps/web/src");

function resolveTsTarget(candidate: string): string | null {
  for (const suffix of ["", ".ts", ".tsx", ".json", "/index.ts"]) {
    const full = candidate + suffix;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
  }
  return null;
}

export function ensureTsHooksRegistered(): void {
  const g = globalThis as Record<symbol, boolean | undefined>;
  if (g[LOADER_SYM]) return;
  g[LOADER_SYM] = true;

  registerHooks({
    resolve(specifier, ctx, nextResolve) {
      if (specifier.startsWith("@/")) {
        const hit = resolveTsTarget(path.join(WEB_SRC_DIR, specifier.slice(2)));
        if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
      }
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        ctx.parentURL?.startsWith("file://")
      ) {
        const parentDir = path.dirname(new URL(ctx.parentURL).pathname);
        const hit = resolveTsTarget(path.resolve(parentDir, specifier));
        if (hit) return { url: pathToFileURL(hit).href, shortCircuit: true };
      }
      return nextResolve(specifier, ctx);
    },
    load(url, ctx, nextLoad) {
      if (url.endsWith(".json")) {
        return {
          format: "module",
          shortCircuit: true,
          source: `export default ${fs.readFileSync(new URL(url), "utf8")};`,
        };
      }
      return nextLoad(url, ctx);
    },
  });
}

ensureTsHooksRegistered();
