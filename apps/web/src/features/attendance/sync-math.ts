// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import type { AcademicStatus } from "./metrics";

export type DirectAttendanceStatus = Exclude<AcademicStatus, "pending">;

export const MAX_OFFLINE_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;

export interface QueuedStudentMutation {
  key: string; // `${userId}::${sessionId}::${studentId}`
  userId: string;
  institutionId?: string;
  sessionId: string;
  studentId: string;
  mutationId: string;
  status: DirectAttendanceStatus;
  clientRevision: number;
  clientTimestampMs: number;
  createdAtMs?: number;
}

export interface QueuedConfirmIntent {
  key: string; // `${userId}::${sessionId}`
  userId: string;
  institutionId?: string;
  sessionId: string;
  intentId: string;
  clientTimestampMs: number;
  createdAtMs?: number;
}

export function isQueuedEntryExpired(
  entry: Pick<QueuedStudentMutation | QueuedConfirmIntent, "createdAtMs" | "clientTimestampMs">,
  nowMs: number = Date.now(),
  maxAgeMs: number = MAX_OFFLINE_QUEUE_AGE_MS
): boolean {
  const originMs = entry.createdAtMs ?? entry.clientTimestampMs;
  if (!Number.isFinite(originMs)) return true;
  return nowMs - originMs > maxAgeMs;
}

export function doesQueuedEntryMatchScope(
  entry: { userId: string; institutionId?: string },
  activeUserId: string,
  activeInstitutionId?: string
): boolean {
  if (entry.userId !== activeUserId) return false;
  if (
    activeInstitutionId &&
    entry.institutionId &&
    entry.institutionId !== activeInstitutionId
  ) {
    return false;
  }
  return true;
}

export function buildMutationStorageKey(
  userId: string,
  sessionId: string,
  studentId: string
): string {
  return `${userId}::${sessionId}::${studentId}`;
}

export function buildConfirmStorageKey(
  userId: string,
  sessionId: string
): string {
  return `${userId}::${sessionId}`;
}

/**
 * Coalesces rapid consecutive edits to the same `(userId, sessionId, studentId)`.
 * Preserves isolation across different users and sessions.
 */
export function coalesceQueuedMutations(
  existing: readonly QueuedStudentMutation[],
  incoming: QueuedStudentMutation
): QueuedStudentMutation[] {
  const next = existing.filter((m) => m.key !== incoming.key);
  next.push(incoming);
  return next;
}

/**
 * Removes acknowledged mutations ONLY when the currently queued `mutationId`
 * still matches what was sent in the acknowledged batch.
 * Prevents older server ACKs from erasing newer local taps made while in flight.
 */
export function reconcileAckedMutations(
  currentQueue: readonly QueuedStudentMutation[],
  ackedBatch: readonly Pick<QueuedStudentMutation, "key" | "mutationId">[]
): QueuedStudentMutation[] {
  const ackedByKey = new Map(ackedBatch.map((m) => [m.key, m.mutationId]));
  return currentQueue.filter((item) => ackedByKey.get(item.key) !== item.mutationId);
}

/**
 * Overlays pending local mutations on top of server-acknowledged records
 * for the exact `(userId, sessionId)` pair only.
 */
export function applyPendingOverlay(params: {
  userId: string;
  institutionId?: string;
  sessionId: string;
  snapshot: readonly { studentId: string }[];
  serverRecords: Record<string, { status: AcademicStatus; revision: number }>;
  pendingMutations: readonly QueuedStudentMutation[];
}): Record<string, AcademicStatus> {
  const result: Record<string, AcademicStatus> = {};
  for (const stu of params.snapshot) {
    result[stu.studentId] = params.serverRecords[stu.studentId]?.status ?? "present";
  }
  for (const mut of params.pendingMutations) {
    if (
      doesQueuedEntryMatchScope(mut, params.userId, params.institutionId) &&
      mut.sessionId === params.sessionId &&
      Object.prototype.hasOwnProperty.call(result, mut.studentId)
    ) {
      result[mut.studentId] = mut.status;
    }
  }
  return result;
}

/**
 * Exponential retry backoff in milliseconds, capped at 25s.
 */
export function computeRetryBackoffMs(attemptNumber: number): number {
  const clampedAttempt = Math.max(1, Math.min(attemptNumber, 5));
  const raw = 1500 * Math.pow(2, clampedAttempt - 1);
  return Math.min(25_000, raw);
}

