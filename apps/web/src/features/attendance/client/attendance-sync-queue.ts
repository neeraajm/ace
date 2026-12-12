// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import {
  buildConfirmStorageKey,
  buildMutationStorageKey,
  type DirectAttendanceStatus,
  doesQueuedEntryMatchScope,
  isQueuedEntryExpired,
  type QueuedConfirmIntent,
  type QueuedStudentMutation,
} from "@/features/attendance/sync-math";

const DB_NAME = "ace_attendance_offline_v1";
const DB_VERSION = 1;
const MUTATION_STORE = "mutations";
const CONFIRM_STORE = "confirms";

// Memory fallback if IndexedDB is unavailable in restricted browser profiles
const memoryMutations = new Map<string, QueuedStudentMutation>();
const memoryConfirms = new Map<string, QueuedConfirmIntent>();

export interface PendingQueueCounts {
  mutationCount: number;
  confirmCount: number;
  totalEntries: number;
  sessionCount: number;
  sessionIds: string[];
}

export interface QueueFlushResult {
  syncedSessions: number;
  purgedSessions: number;
  remainingSessions: number;
  authExpired: boolean;
  networkOrServerFailed: boolean;
}

function getIndexedDbFactory(): IDBFactory | null {
  if (typeof window !== "undefined" && typeof window.indexedDB !== "undefined") {
    return window.indexedDB;
  }
  const g = globalThis as { indexedDB?: IDBFactory };
  return typeof g.indexedDB !== "undefined" ? g.indexedDB : null;
}

function openDb(): Promise<IDBDatabase | null> {
  const factory = getIndexedDbFactory();
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = factory.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(MUTATION_STORE)) {
          const store = db.createObjectStore(MUTATION_STORE, { keyPath: "key" });
          store.createIndex("by_user_session", ["userId", "sessionId"], {
            unique: false,
          });
          store.createIndex("by_user", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains(CONFIRM_STORE)) {
          const cStore = db.createObjectStore(CONFIRM_STORE, { keyPath: "key" });
          cStore.createIndex("by_user", "userId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function createClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export async function enqueueStudentMutation(params: {
  userId: string;
  institutionId?: string;
  sessionId: string;
  studentId: string;
  status: DirectAttendanceStatus;
  clientRevision: number;
  nowMs?: number;
}): Promise<QueuedStudentMutation> {
  const ts = params.nowMs ?? Date.now();
  const item: QueuedStudentMutation = {
    key: buildMutationStorageKey(params.userId, params.sessionId, params.studentId),
    userId: params.userId,
    institutionId: params.institutionId,
    sessionId: params.sessionId,
    studentId: params.studentId,
    mutationId: createClientUuid(),
    status: params.status,
    clientRevision: params.clientRevision,
    clientTimestampMs: ts,
    createdAtMs: ts,
  };

  memoryMutations.set(item.key, item);
  const db = await openDb();
  if (!db) return item;

  try {
    const tx = db.transaction(MUTATION_STORE, "readwrite");
    const txDone = idbTxDone(tx);
    tx.objectStore(MUTATION_STORE).put(item);
    await txDone;
  } catch {
    // Kept in memory fallback
  } finally {
    db.close();
  }
  return item;
}

export async function enqueueConfirmIntent(params: {
  userId: string;
  institutionId?: string;
  sessionId: string;
  nowMs?: number;
}): Promise<QueuedConfirmIntent> {
  const ts = params.nowMs ?? Date.now();
  const intent: QueuedConfirmIntent = {
    key: buildConfirmStorageKey(params.userId, params.sessionId),
    userId: params.userId,
    institutionId: params.institutionId,
    sessionId: params.sessionId,
    intentId: createClientUuid(),
    clientTimestampMs: ts,
    createdAtMs: ts,
  };

  memoryConfirms.set(intent.key, intent);
  const db = await openDb();
  if (!db) return intent;

  try {
    const tx = db.transaction(CONFIRM_STORE, "readwrite");
    const txDone = idbTxDone(tx);
    tx.objectStore(CONFIRM_STORE).put(intent);
    await txDone;
  } catch {
    // Kept in memory fallback
  } finally {
    db.close();
  }
  return intent;
}

/**
 * Deletes queued entries exceeding the 24h maximum offline retention policy.
 */
export async function purgeExpiredQueueEntries(
  nowMs: number = Date.now()
): Promise<number> {
  let removed = 0;
  for (const [k, v] of memoryMutations.entries()) {
    if (isQueuedEntryExpired(v, nowMs)) {
      memoryMutations.delete(k);
      removed++;
    }
  }
  for (const [k, v] of memoryConfirms.entries()) {
    if (isQueuedEntryExpired(v, nowMs)) {
      memoryConfirms.delete(k);
      removed++;
    }
  }

  const db = await openDb();
  if (!db) return removed;
  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readwrite");
    const txDone = idbTxDone(tx);
    const mutStore = tx.objectStore(MUTATION_STORE);
    const confStore = tx.objectStore(CONFIRM_STORE);
    const allMuts = await idbReq<QueuedStudentMutation[]>(mutStore.getAll());
    const allConfs = await idbReq<QueuedConfirmIntent[]>(confStore.getAll());
    for (const m of allMuts) {
      if (isQueuedEntryExpired(m, nowMs)) {
        mutStore.delete(m.key);
        removed++;
      }
    }
    for (const c of allConfs) {
      if (isQueuedEntryExpired(c, nowMs)) {
        confStore.delete(c.key);
        removed++;
      }
    }
    await txDone;
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
  return removed;
}

/**
 * Deletes every offline-queued mutation and confirm intent belonging to `userId`.
 */
export async function purgeUserQueue(userId: string): Promise<number> {
  let removed = 0;
  for (const [k, v] of memoryMutations.entries()) {
    if (v.userId === userId) {
      memoryMutations.delete(k);
      removed++;
    }
  }
  for (const [k, v] of memoryConfirms.entries()) {
    if (v.userId === userId) {
      memoryConfirms.delete(k);
      removed++;
    }
  }

  const db = await openDb();
  if (!db) return removed;
  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readwrite");
    const txDone = idbTxDone(tx);
    const mutStore = tx.objectStore(MUTATION_STORE);
    const confStore = tx.objectStore(CONFIRM_STORE);
    const muts = await idbReq<QueuedStudentMutation[]>(
      mutStore.index("by_user").getAll(userId)
    );
    const confs = await idbReq<QueuedConfirmIntent[]>(
      confStore.index("by_user").getAll(userId)
    );
    for (const m of muts) {
      mutStore.delete(m.key);
      removed++;
    }
    for (const c of confs) {
      confStore.delete(c.key);
      removed++;
    }
    await txDone;
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
  return removed;
}

/**
 * Purges any offline-queued mutations/intents on this browser that do NOT belong
 * strictly to `(activeUserId, activeInstitutionId)` (prevents shared-device leaks
 * across logins or institutional switches).
 */
export async function purgeForeignUserQueues(
  activeUserId: string,
  activeInstitutionId?: string
): Promise<number> {
  let removed = 0;
  for (const [k, v] of memoryMutations.entries()) {
    if (!doesQueuedEntryMatchScope(v, activeUserId, activeInstitutionId)) {
      memoryMutations.delete(k);
      removed++;
    }
  }
  for (const [k, v] of memoryConfirms.entries()) {
    if (!doesQueuedEntryMatchScope(v, activeUserId, activeInstitutionId)) {
      memoryConfirms.delete(k);
      removed++;
    }
  }

  const db = await openDb();
  if (!db) return removed;
  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readwrite");
    const txDone = idbTxDone(tx);
    const mutStore = tx.objectStore(MUTATION_STORE);
    const confStore = tx.objectStore(CONFIRM_STORE);
    const allMuts = await idbReq<QueuedStudentMutation[]>(mutStore.getAll());
    const allConfs = await idbReq<QueuedConfirmIntent[]>(confStore.getAll());
    for (const m of allMuts) {
      if (!doesQueuedEntryMatchScope(m, activeUserId, activeInstitutionId)) {
        mutStore.delete(m.key);
        removed++;
      }
    }
    for (const c of allConfs) {
      if (!doesQueuedEntryMatchScope(c, activeUserId, activeInstitutionId)) {
        confStore.delete(c.key);
        removed++;
      }
    }
    await txDone;
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
  return removed;
}

export async function readSessionQueue(
  userId: string,
  sessionId: string,
  opts?: { institutionId?: string; nowMs?: number }
): Promise<{
  mutations: QueuedStudentMutation[];
  confirmIntent: QueuedConfirmIntent | null;
}> {
  const nowMs = opts?.nowMs ?? Date.now();
  await purgeExpiredQueueEntries(nowMs);
  const confirmKey = buildConfirmStorageKey(userId, sessionId);

  const filterMut = (m: QueuedStudentMutation) =>
    doesQueuedEntryMatchScope(m, userId, opts?.institutionId) &&
    m.sessionId === sessionId &&
    !isQueuedEntryExpired(m, nowMs);

  const filterConfirm = (c: QueuedConfirmIntent | undefined | null) =>
    c &&
    doesQueuedEntryMatchScope(c, userId, opts?.institutionId) &&
    c.sessionId === sessionId &&
    !isQueuedEntryExpired(c, nowMs)
      ? c
      : null;

  const db = await openDb();
  if (!db) {
    return {
      mutations: Array.from(memoryMutations.values()).filter(filterMut),
      confirmIntent: filterConfirm(memoryConfirms.get(confirmKey)),
    };
  }

  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readonly");
    const txDone = idbTxDone(tx);
    const idx = tx.objectStore(MUTATION_STORE).index("by_user_session");
    const mutations = await idbReq<QueuedStudentMutation[]>(
      idx.getAll([userId, sessionId])
    );
    const confirmIntent = await idbReq<QueuedConfirmIntent | undefined>(
      tx.objectStore(CONFIRM_STORE).get(confirmKey)
    );
    await txDone;
    return {
      mutations: mutations.filter(filterMut),
      confirmIntent: filterConfirm(confirmIntent),
    };
  } catch {
    return {
      mutations: Array.from(memoryMutations.values()).filter(filterMut),
      confirmIntent: filterConfirm(memoryConfirms.get(confirmKey)),
    };
  } finally {
    db.close();
  }
}

export async function acknowledgeSessionBatch(params: {
  userId: string;
  sessionId: string;
  ackedMutations: readonly QueuedStudentMutation[];
  ackedConfirmIntentId?: string | null;
}): Promise<void> {
  for (const sent of params.ackedMutations) {
    const existing = memoryMutations.get(sent.key);
    if (existing?.mutationId === sent.mutationId) {
      memoryMutations.delete(sent.key);
    }
  }
  const confirmKey = buildConfirmStorageKey(params.userId, params.sessionId);
  if (params.ackedConfirmIntentId) {
    const existingConfirm = memoryConfirms.get(confirmKey);
    if (existingConfirm?.intentId === params.ackedConfirmIntentId) {
      memoryConfirms.delete(confirmKey);
    }
  }

  const db = await openDb();
  if (!db) return;

  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readwrite");
    const txDone = idbTxDone(tx);
    const mutStore = tx.objectStore(MUTATION_STORE);
    for (const sent of params.ackedMutations) {
      const current = await idbReq<QueuedStudentMutation | undefined>(
        mutStore.get(sent.key)
      );
      if (current && current.mutationId === sent.mutationId) {
        mutStore.delete(sent.key);
      }
    }
    if (params.ackedConfirmIntentId) {
      const confStore = tx.objectStore(CONFIRM_STORE);
      const currentConf = await idbReq<QueuedConfirmIntent | undefined>(
        confStore.get(confirmKey)
      );
      if (currentConf && currentConf.intentId === params.ackedConfirmIntentId) {
        confStore.delete(confirmKey);
      }
    }
    await txDone;
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
}

export async function clearSessionQueue(
  userId: string,
  sessionId: string
): Promise<void> {
  for (const [k, v] of memoryMutations.entries()) {
    if (v.userId === userId && v.sessionId === sessionId) {
      memoryMutations.delete(k);
    }
  }
  memoryConfirms.delete(buildConfirmStorageKey(userId, sessionId));

  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readwrite");
    const txDone = idbTxDone(tx);
    const mutStore = tx.objectStore(MUTATION_STORE);
    const items = await idbReq<QueuedStudentMutation[]>(
      mutStore.index("by_user_session").getAll([userId, sessionId])
    );
    for (const item of items) {
      mutStore.delete(item.key);
    }
    tx.objectStore(CONFIRM_STORE).delete(
      buildConfirmStorageKey(userId, sessionId)
    );
    await txDone;
  } catch {
    // Non-fatal
  } finally {
    db.close();
  }
}

export async function countPendingForUser(
  userId: string,
  institutionId?: string,
  nowMs: number = Date.now()
): Promise<PendingQueueCounts> {
  await purgeExpiredQueueEntries(nowMs);

  const mutKeys = new Set<string>();
  const confKeys = new Set<string>();
  const sessionIds = new Set<string>();

  for (const m of memoryMutations.values()) {
    if (
      doesQueuedEntryMatchScope(m, userId, institutionId) &&
      !isQueuedEntryExpired(m, nowMs)
    ) {
      mutKeys.add(m.key);
      sessionIds.add(m.sessionId);
    }
  }
  for (const c of memoryConfirms.values()) {
    if (
      doesQueuedEntryMatchScope(c, userId, institutionId) &&
      !isQueuedEntryExpired(c, nowMs)
    ) {
      confKeys.add(c.key);
      sessionIds.add(c.sessionId);
    }
  }

  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction([MUTATION_STORE, CONFIRM_STORE], "readonly");
      const txDone = idbTxDone(tx);
      const muts = await idbReq<QueuedStudentMutation[]>(
        tx.objectStore(MUTATION_STORE).index("by_user").getAll(userId)
      );
      const confs = await idbReq<QueuedConfirmIntent[]>(
        tx.objectStore(CONFIRM_STORE).index("by_user").getAll(userId)
      );
      await txDone;
      for (const m of muts) {
        if (
          doesQueuedEntryMatchScope(m, userId, institutionId) &&
          !isQueuedEntryExpired(m, nowMs)
        ) {
          mutKeys.add(m.key);
          sessionIds.add(m.sessionId);
        }
      }
      for (const c of confs) {
        if (
          doesQueuedEntryMatchScope(c, userId, institutionId) &&
          !isQueuedEntryExpired(c, nowMs)
        ) {
          confKeys.add(c.key);
          sessionIds.add(c.sessionId);
        }
      }
    } catch {
      // Memory fallback already collected valid items
    } finally {
      db.close();
    }
  }

  return {
    mutationCount: mutKeys.size,
    confirmCount: confKeys.size,
    totalEntries: mutKeys.size + confKeys.size,
    sessionCount: sessionIds.size,
    sessionIds: Array.from(sessionIds),
  };
}

export async function listPendingSessionIdsForUser(
  userId: string,
  institutionId?: string
): Promise<string[]> {
  const counts = await countPendingForUser(userId, institutionId);
  return counts.sessionIds;
}

/**
 * Flushes all pending offline changes for the given user/institution with explicit outcome tracking.
 * When `purgeOnAuthError !== false` and the server responds 401 (expired/revoked session),
 * clears remaining queued changes for that user so orphaned records do not remain on shared devices.
 */
export async function flushAllPendingSessionsForUserDetailed(
  userId: string,
  opts?: {
    institutionId?: string;
    purgeOnAuthError?: boolean;
    nowMs?: number;
  }
): Promise<QueueFlushResult> {
  const nowMs = opts?.nowMs ?? Date.now();
  await purgeExpiredQueueEntries(nowMs);
  const initialCounts = await countPendingForUser(userId, opts?.institutionId, nowMs);

  if (initialCounts.sessionCount === 0) {
    return {
      syncedSessions: 0,
      purgedSessions: 0,
      remainingSessions: 0,
      authExpired: false,
      networkOrServerFailed: false,
    };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      syncedSessions: 0,
      purgedSessions: 0,
      remainingSessions: initialCounts.sessionCount,
      authExpired: false,
      networkOrServerFailed: true,
    };
  }

  let syncedSessions = 0;
  let purgedSessions = 0;
  let authExpired = false;
  let networkOrServerFailed = false;

  for (const sessionId of initialCounts.sessionIds) {
    const { mutations, confirmIntent } = await readSessionQueue(userId, sessionId, {
      institutionId: opts?.institutionId,
      nowMs,
    });
    if (mutations.length === 0 && !confirmIntent) continue;

    try {
      const res = await fetch(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            batchId: createClientUuid(),
            confirm: Boolean(confirmIntent),
            mutations: mutations.map((m) => ({
              mutationId: m.mutationId,
              studentId: m.studentId,
              status: m.status,
              clientRevision: m.clientRevision,
              clientTimestampMs: m.clientTimestampMs,
            })),
          }),
        }
      );

      if (res.ok) {
        await acknowledgeSessionBatch({
          userId,
          sessionId,
          ackedMutations: mutations,
          ackedConfirmIntentId: confirmIntent?.intentId,
        });
        syncedSessions++;
      } else if (res.status === 401) {
        authExpired = true;
        if (opts?.purgeOnAuthError !== false) {
          await purgeUserQueue(userId);
        }
        break;
      } else if (res.status === 403 || res.status === 404) {
        await clearSessionQueue(userId, sessionId);
        purgedSessions++;
      } else if (res.status === 409) {
        const data = await res.json().catch(() => null);
        if (
          data?.code === "SESSION_LOCKED" ||
          data?.code === "SESSION_CANCELLED"
        ) {
          await clearSessionQueue(userId, sessionId);
          purgedSessions++;
        } else {
          networkOrServerFailed = true;
        }
      } else {
        networkOrServerFailed = true;
      }
    } catch {
      networkOrServerFailed = true;
    }
  }

  const afterCounts = await countPendingForUser(userId, opts?.institutionId, nowMs);
  return {
    syncedSessions,
    purgedSessions,
    remainingSessions: afterCounts.sessionCount,
    authExpired,
    networkOrServerFailed,
  };
}

/**
 * Background recovery helper called when a teacher opens `/teach` or regains network connectivity.
 * Only flushes entries partitioned to the currently authenticated `userId`.
 */
export async function flushAllPendingSessionsForUser(
  userId: string,
  institutionId?: string
): Promise<number> {
  const result = await flushAllPendingSessionsForUserDetailed(userId, {
    institutionId,
  });
  return result.syncedSessions;
}
