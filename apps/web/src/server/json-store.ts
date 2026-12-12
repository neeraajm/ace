// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import fs from "node:fs";
import path from "node:path";
import { buildInitialWorkspaceState } from "./fixtures/seed-data";
import type { AttendanceWorkspaceState } from "./types";

export const JSON_STORE_VERSION = "ace-workspace-v1";

interface DevJsonCacheSlot {
  version: string;
  filePath: string;
  state: AttendanceWorkspaceState | null;
}

declare global {
  var __attendanceJsonDevSlot: DevJsonCacheSlot | undefined;
}

function getDefaultDevStatePath(): string {
  return path.join(process.cwd(), ".attendance-dev.json");
}

export interface JsonWorkspaceStoreOptions {
  filePath?: string;
  isolated?: boolean;
}

export class JsonWorkspaceStore {
  private readonly filePath: string;
  private readonly useSharedDevSlot: boolean;
  private localState: AttendanceWorkspaceState | null = null;

  constructor(options?: JsonWorkspaceStoreOptions) {
    this.filePath = options?.filePath ?? getDefaultDevStatePath();
    // Share in-memory state across recreated AttendanceService instances during
    // local/dev HMR reloads only when PostgreSQL is inactive and isolation is not requested.
    this.useSharedDevSlot =
      !options?.isolated && !process.env.DATABASE_URL;
  }

  private readCachedState(): AttendanceWorkspaceState | null {
    if (!this.useSharedDevSlot) {
      return this.localState;
    }
    const slot = globalThis.__attendanceJsonDevSlot;
    if (
      slot &&
      slot.version === JSON_STORE_VERSION &&
      slot.filePath === this.filePath
    ) {
      return slot.state;
    }
    return null;
  }

  private writeCachedState(state: AttendanceWorkspaceState | null): void {
    if (!this.useSharedDevSlot) {
      this.localState = state;
      return;
    }
    globalThis.__attendanceJsonDevSlot = {
      version: JSON_STORE_VERSION,
      filePath: this.filePath,
      state,
    };
  }

  load(): AttendanceWorkspaceState {
    const cached = this.readCachedState();
    if (cached) return cached;

    if (
      process.env.VERCEL !== "1" &&
      fs.existsSync(/*turbopackIgnore: true*/ this.filePath)
    ) {
      try {
        const parsed = JSON.parse(
          fs.readFileSync(/*turbopackIgnore: true*/ this.filePath, "utf8")
        ) as AttendanceWorkspaceState;
        // Accept only current workspace snapshots; re-seed legacy pre-decoupling stores
        const isCurrentStoreFormat =
          parsed.storeVersion === JSON_STORE_VERSION ||
          (Array.isArray(parsed.classrooms) && parsed.classrooms.length > 0);
        if (
          isCurrentStoreFormat &&
          parsed.institution?.id &&
          parsed.classroom?.code &&
          Array.isArray(parsed.users) &&
          Array.isArray(parsed.students)
        ) {
          this.writeCachedState(parsed);
          return parsed;
        }
      } catch {
        // Fall through to re-seed cleanly if local dev file is unreadable
      }
    }

    const initial = buildInitialWorkspaceState();
    this.save(initial);
    return initial;
  }

  save(nextState: AttendanceWorkspaceState) {
    nextState.storeVersion = JSON_STORE_VERSION;
    this.writeCachedState(nextState);
    if (process.env.VERCEL === "1") return;
    const payload = JSON.stringify(nextState, null, 2);
    const tmpPath = `${this.filePath}.tmp-${process.pid}`;
    try {
      fs.writeFileSync(/*turbopackIgnore: true*/ tmpPath, payload);
      fs.renameSync(/*turbopackIgnore: true*/ tmpPath, this.filePath);
    } catch {
      try {
        fs.writeFileSync(/*turbopackIgnore: true*/ this.filePath, payload);
      } catch {
        // Non-fatal in read-only environments
      }
    }
  }
}
