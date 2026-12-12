// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import {
  assertValidIanaTimeZone,
  computeInstitutionalDayEndUtcIso,
} from "@/lib/time/institutional-time";

export type SessionLifecycle =
  | "not_taken"
  | "in_progress"
  | "recorded"
  | "locked"
  | "cancelled";

export type RawSessionStatus = "collecting" | "finalized" | "cancelled";

/**
 * Reads the configurable editing window (in minutes) from server environment.
 * Returns null to use the default end-of-academic-day (23:59:59.999 in the
 * institution's IANA timezone) policy.
 */
export function resolveServerEditWindowMinutes(): number | null {
  if (typeof process === "undefined") return null;
  const raw = process.env.ATTENDANCE_EDIT_WINDOW_MINUTES;
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

/**
 * Computes when direct editing closes and the session automatically locks.
 * Default policy: end of the session's academic date (23:59:59.999) in the
 * institution's explicit IANA timezone, or `openedAtIso + windowMinutes` when
 * explicitly configured via ATTENDANCE_EDIT_WINDOW_MINUTES.
 */
export function computeEditableUntilIso(params: {
  academicDate: string;
  openedAtIso: string;
  timeZone?: string | null;
  windowMinutes?: number | null;
}): string {
  if (params.windowMinutes && params.windowMinutes > 0) {
    const openedMs = Date.parse(params.openedAtIso);
    if (Number.isNaN(openedMs)) {
      throw new RangeError(`Invalid openedAtIso timestamp: ${params.openedAtIso}`);
    }
    return new Date(openedMs + params.windowMinutes * 60_000).toISOString();
  }
  const validTimeZone = assertValidIanaTimeZone(
    params.timeZone,
    "computeEditableUntilIso"
  );
  return computeInstitutionalDayEndUtcIso(params.academicDate, validTimeZone);
}

/**
 * Resolves the UI/API session lifecycle separately from synchronization state:
 * - not_taken: provisionally initialized (default-present), unverified, zero teacher edits
 * - in_progress: teacher modifications started/synced, still awaiting inline confirmation
 * - recorded: verified (included in official stats), directly editable until editableUntilIso
 * - locked: verified & editing window ended (edits require audit-reason amendment)
 * - cancelled: cancelled hour
 */
export function resolveSessionLifecycle(params: {
  rawStatus: RawSessionStatus;
  academicDate: string;
  openedAtIso: string;
  timeZone?: string | null;
  verifiedAtIso?: string | null;
  editableUntilIso?: string | null;
  teacherEdited?: boolean;
  hasNonDefaultRecords?: boolean;
  now?: Date;
  windowMinutes?: number | null;
}): SessionLifecycle {
  if (params.timeZone !== undefined && params.timeZone !== null) {
    assertValidIanaTimeZone(params.timeZone, "resolveSessionLifecycle");
  }
  if (params.rawStatus === "cancelled") {
    return "cancelled";
  }

  const cutoffIso =
    params.editableUntilIso ??
    computeEditableUntilIso({
      academicDate: params.academicDate,
      openedAtIso: params.openedAtIso,
      timeZone: params.timeZone,
      windowMinutes: params.windowMinutes,
    });
  const cutoffMs = Date.parse(cutoffIso);
  const nowMs = (params.now ?? new Date()).getTime();
  const isPastWindow = Number.isFinite(cutoffMs) ? nowMs > cutoffMs : false;

  const isVerified =
    params.rawStatus === "finalized" || Boolean(params.verifiedAtIso);

  if (isVerified) {
    return isPastWindow ? "locked" : "recorded";
  }

  if (params.teacherEdited || Boolean(params.hasNonDefaultRecords)) {
    return "in_progress";
  }

  return "not_taken";
}

/**
 * True only when the session is confirmed/verified (never counts provisional default-present opens).
 */
export function isSessionOfficiallyCounted(params: {
  status: RawSessionStatus;
  verifiedAtIso?: string | null;
}): boolean {
  if (params.status === "cancelled") return false;
  return params.status === "finalized" || Boolean(params.verifiedAtIso);
}

export function isSessionDirectEditable(lifecycle: SessionLifecycle): boolean {
  return (
    lifecycle === "not_taken" ||
    lifecycle === "in_progress" ||
    lifecycle === "recorded"
  );
}
