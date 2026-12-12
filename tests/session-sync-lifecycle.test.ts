// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

import assert from "node:assert/strict";
import test from "node:test";
import { ensureTsHooksRegistered } from "./postgres/ts-loader.ts";
import {
  applyPendingOverlay,
  buildConfirmStorageKey,
  buildMutationStorageKey,
  coalesceQueuedMutations,
  computeRetryBackoffMs,
  doesQueuedEntryMatchScope,
  isQueuedEntryExpired,
  MAX_OFFLINE_QUEUE_AGE_MS,
  reconcileAckedMutations,
  type QueuedStudentMutation,
} from "../apps/web/src/features/attendance/sync-math.ts";

ensureTsHooksRegistered();

const {
  computeEditableUntilIso,
  isSessionDirectEditable,
  isSessionOfficiallyCounted,
  resolveSessionLifecycle,
} = await import("../apps/web/src/features/attendance/session-lifecycle.ts");
const {
  countPendingForUser,
  enqueueConfirmIntent,
  enqueueStudentMutation,
  flushAllPendingSessionsForUserDetailed,
  purgeExpiredQueueEntries,
  purgeForeignUserQueues,
  purgeUserQueue,
  readSessionQueue,
} = await import(
  "../apps/web/src/features/attendance/client/attendance-sync-queue.ts"
);

test("session lifecycle distinguishes provisional open, in-progress, recorded, locked, and official stats", () => {
  const academicDate = "2026-12-10";
  const openedAtIso = "2026-12-10T04:00:00.000Z"; // 09:30 IST
  const editableUntilIso = computeEditableUntilIso({
    academicDate,
    openedAtIso,
    timeZone: "Asia/Kolkata",
  });

  // Default end-of-day cutoff: 23:59:59.999 +05:30 = 18:29:59.999Z
  assert.equal(editableUntilIso, "2026-12-10T18:29:59.999Z");

  // 1. Just opened provisionally -> not_taken, NOT counted in official stats
  assert.equal(
    resolveSessionLifecycle({
      rawStatus: "collecting",
      academicDate,
      openedAtIso,
      verifiedAtIso: null,
      editableUntilIso,
      teacherEdited: false,
      now: new Date("2026-12-10T04:05:00.000Z"),
    }),
    "not_taken"
  );
  assert.equal(
    isSessionOfficiallyCounted({ status: "collecting", verifiedAtIso: null }),
    false
  );

  // 2. Teacher marked exceptions and auto-synced -> in_progress, still NOT official until confirmed
  assert.equal(
    resolveSessionLifecycle({
      rawStatus: "collecting",
      academicDate,
      openedAtIso,
      verifiedAtIso: null,
      editableUntilIso,
      teacherEdited: true,
      now: new Date("2026-12-10T04:06:00.000Z"),
    }),
    "in_progress"
  );
  assert.equal(
    isSessionOfficiallyCounted({ status: "collecting", verifiedAtIso: null }),
    false
  );

  // 3. Teacher confirmed (all-present or with exceptions) inside same-day window -> recorded + editable + official!
  const recordedLifecycle = resolveSessionLifecycle({
    rawStatus: "finalized",
    academicDate,
    openedAtIso,
    verifiedAtIso: "2026-12-10T04:07:00.000Z",
    editableUntilIso,
    teacherEdited: false,
    now: new Date("2026-12-10T10:00:00.000Z"), // 15:30 IST
  });
  assert.equal(recordedLifecycle, "recorded");
  assert.equal(isSessionDirectEditable(recordedLifecycle), true);
  assert.equal(
    isSessionOfficiallyCounted({
      status: "finalized",
      verifiedAtIso: "2026-12-10T04:07:00.000Z",
    }),
    true
  );

  // 4. Past 23:59:59 IST -> automatically transitions to locked (audit-only amend)
  const lockedLifecycle = resolveSessionLifecycle({
    rawStatus: "finalized",
    academicDate,
    openedAtIso,
    verifiedAtIso: "2026-12-10T04:07:00.000Z",
    editableUntilIso,
    teacherEdited: true,
    now: new Date("2026-12-10T18:30:05.000Z"), // Dec 11 00:00:05 IST
  });
  assert.equal(lockedLifecycle, "locked");
  assert.equal(isSessionDirectEditable(lockedLifecycle), false);

  // 5. Configurable custom edit window (e.g. 90 minutes)
  const customCutoff = computeEditableUntilIso({
    academicDate,
    openedAtIso,
    windowMinutes: 90,
  });
  assert.equal(
    resolveSessionLifecycle({
      rawStatus: "finalized",
      academicDate,
      openedAtIso,
      verifiedAtIso: openedAtIso,
      editableUntilIso: customCutoff,
      now: new Date("2026-12-10T05:29:00.000Z"),
    }),
    "recorded"
  );
  assert.equal(
    resolveSessionLifecycle({
      rawStatus: "finalized",
      academicDate,
      openedAtIso,
      verifiedAtIso: openedAtIso,
      editableUntilIso: customCutoff,
      now: new Date("2026-12-10T05:31:00.000Z"),
    }),
    "locked"
  );
});

test("optimistic queue coalesces edits, prevents stale server ACK races, and isolates users", () => {
  const u1 = "usr-teacher-1";
  const u2 = "usr-teacher-2";
  const s1 = "ses-1";
  const s2 = "ses-2";

  const tap1: QueuedStudentMutation = {
    key: buildMutationStorageKey(u1, s1, "stu-04"),
    userId: u1,
    sessionId: s1,
    studentId: "stu-04",
    mutationId: "mut-1",
    status: "absent",
    clientRevision: 1,
    clientTimestampMs: 1000,
  };
  const tap2OtherStu: QueuedStudentMutation = {
    key: buildMutationStorageKey(u1, s1, "stu-20"),
    userId: u1,
    sessionId: s1,
    studentId: "stu-20",
    mutationId: "mut-2",
    status: "absent",
    clientRevision: 1,
    clientTimestampMs: 1100,
  };
  const tap3Revert04: QueuedStudentMutation = {
    key: buildMutationStorageKey(u1, s1, "stu-04"),
    userId: u1,
    sessionId: s1,
    studentId: "stu-04",
    mutationId: "mut-3",
    status: "late",
    clientRevision: 1,
    clientTimestampMs: 1200,
  };

  let queue: QueuedStudentMutation[] = [];
  queue = coalesceQueuedMutations(queue, tap1);
  queue = coalesceQueuedMutations(queue, tap2OtherStu);
  queue = coalesceQueuedMutations(queue, tap3Revert04);

  // Rapid taps on stu-04 coalesced to a single pending entry ("late")
  assert.equal(queue.length, 2);
  assert.equal(
    queue.find((q) => q.studentId === "stu-04")?.mutationId,
    "mut-3"
  );

  // Stale ACK race test: batch sent mut-1 ("absent") for stu-04 BEFORE user tapped mut-3 ("late").
  // Reconciling with sent mut-1 must NOT erase mut-3!
  const afterStaleAck = reconcileAckedMutations(queue, [
    { key: tap1.key, mutationId: "mut-1" },
    { key: tap2OtherStu.key, mutationId: "mut-2" },
  ]);
  assert.equal(afterStaleAck.length, 1);
  assert.equal(afterStaleAck[0].studentId, "stu-04");
  assert.equal(afterStaleAck[0].status, "late");
  assert.equal(afterStaleAck[0].mutationId, "mut-3");

  // User + session isolation on optimistic overlay
  const snapshot = [{ studentId: "stu-01" }, { studentId: "stu-04" }];
  const serverRecords = {
    "stu-01": { status: "present" as const, revision: 1 },
    "stu-04": { status: "present" as const, revision: 1 },
  };

  const u1Overlay = applyPendingOverlay({
    userId: u1,
    sessionId: s1,
    snapshot,
    serverRecords,
    pendingMutations: afterStaleAck,
  });
  assert.equal(u1Overlay["stu-04"], "late");

  // Different user (u2) or different session (s2) MUST NOT see u1's pending queue
  const u2Overlay = applyPendingOverlay({
    userId: u2,
    sessionId: s1,
    snapshot,
    serverRecords,
    pendingMutations: afterStaleAck,
  });
  assert.equal(u2Overlay["stu-04"], "present");

  const s2Overlay = applyPendingOverlay({
    userId: u1,
    sessionId: s2,
    snapshot,
    serverRecords,
    pendingMutations: afterStaleAck,
  });
  assert.equal(s2Overlay["stu-04"], "present");

  assert.equal(computeRetryBackoffMs(1), 1500);
  assert.equal(computeRetryBackoffMs(2), 3000);
  assert.equal(computeRetryBackoffMs(10), 24000);
});

function installMockIndexedDb() {
  const stores = new Map<string, Map<string, Record<string, unknown>>>([
    ["mutations", new Map()],
    ["confirms", new Map()],
  ]);

  const makeReq = <T,>(result: T): IDBRequest<T> => {
    const req: Record<string, unknown> = {
      result,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      if (typeof req.onsuccess === "function") {
        (req.onsuccess as () => void)();
      }
    });
    return req as unknown as IDBRequest<T>;
  };

  const makeObjectStore = (storeName: string) => {
    const backing = stores.get(storeName)!;
    return {
      createIndex: () => ({}),
      put: (val: Record<string, unknown>) => {
        backing.set(String(val.key), structuredClone(val));
        return makeReq(val.key);
      },
      get: (key: string) => makeReq(structuredClone(backing.get(key))),
      getAll: () =>
        makeReq(Array.from(backing.values()).map((v) => structuredClone(v))),
      delete: (key: string) => {
        backing.delete(key);
        return makeReq(undefined);
      },
      index: (idxName: string) => ({
        getAll: (query: unknown) => {
          const all = Array.from(backing.values()).map((v) =>
            structuredClone(v)
          );
          if (idxName === "by_user") {
            return makeReq(all.filter((r) => r.userId === query));
          }
          if (idxName === "by_user_session" && Array.isArray(query)) {
            return makeReq(
              all.filter(
                (r) => r.userId === query[0] && r.sessionId === query[1]
              )
            );
          }
          return makeReq(all);
        },
      }),
    };
  };

  const fakeFactory = {
    open: () => {
      const req: Record<string, unknown> = {
        result: {
          objectStoreNames: { contains: () => true },
          createObjectStore: (name: string) => makeObjectStore(name),
          transaction: () => {
            const tx: Record<string, unknown> = {
              objectStore: (name: string) => makeObjectStore(name),
              oncomplete: null,
              onerror: null,
              onabort: null,
            };
            setTimeout(() => {
              if (typeof tx.oncomplete === "function") {
                (tx.oncomplete as () => void)();
              }
            }, 0);
            return tx;
          },
          close: () => {},
        },
        onsuccess: null,
        onupgradeneeded: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        if (typeof req.onupgradeneeded === "function") {
          (req.onupgradeneeded as () => void)();
        }
        if (typeof req.onsuccess === "function") {
          (req.onsuccess as () => void)();
        }
      });
      return req;
    },
  } as unknown as IDBFactory;

  return { fakeFactory, stores };
}

test("F-09 offline queue partitions users/institutions, enforces TTL, flushes cleanly, and purges on discard or 401 expiry", async () => {
  const prevIdb = (globalThis as { indexedDB?: unknown }).indexedDB;
  const prevFetch = globalThis.fetch;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  const { fakeFactory, stores } = installMockIndexedDb();
  (globalThis as { indexedDB?: IDBFactory }).indexedDB = fakeFactory;

  const setOnline = (online: boolean) => {
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: online },
      configurable: true,
    });
  };

  try {
    const instA = "11111111-1111-4111-8111-111111111111";
    const instB = "22222222-2222-4222-8222-222222222222";
    const userA = "usr-teacher-a";
    const userB = "usr-teacher-b";
    const baseMs = 1_800_000_000_000;

    // Pure scope + TTL math helpers
    assert.equal(
      isQueuedEntryExpired(
        { clientTimestampMs: baseMs, createdAtMs: baseMs },
        baseMs + MAX_OFFLINE_QUEUE_AGE_MS
      ),
      false
    );
    assert.equal(
      isQueuedEntryExpired(
        { clientTimestampMs: baseMs, createdAtMs: baseMs },
        baseMs + MAX_OFFLINE_QUEUE_AGE_MS + 1
      ),
      true
    );
    assert.equal(
      doesQueuedEntryMatchScope(
        { userId: userA, institutionId: instA },
        userA,
        instB
      ),
      false
    );

    // 1. Empty queue completes cleanly
    setOnline(true);
    const emptyCounts = await countPendingForUser(userA, instA, baseMs);
    assert.equal(emptyCounts.totalEntries, 0);
    const emptyFlush = await flushAllPendingSessionsForUserDetailed(userA, {
      institutionId: instA,
      nowMs: baseMs,
    });
    assert.equal(emptyFlush.remainingSessions, 0);
    assert.equal(emptyFlush.authExpired, false);

    // 2. Online flush acknowledges mutations & confirm intent cleanly
    await enqueueStudentMutation({
      userId: userA,
      institutionId: instA,
      sessionId: "ses-sync-ok",
      studentId: "stu-1",
      status: "absent",
      clientRevision: 1,
      nowMs: baseMs,
    });
    await enqueueConfirmIntent({
      userId: userA,
      institutionId: instA,
      sessionId: "ses-sync-ok",
      nowMs: baseMs,
    });
    assert.equal(
      (await countPendingForUser(userA, instA, baseMs)).totalEntries,
      2
    );

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    const okFlush = await flushAllPendingSessionsForUserDetailed(userA, {
      institutionId: instA,
      nowMs: baseMs,
    });
    assert.equal(okFlush.syncedSessions, 1);
    assert.equal(okFlush.remainingSessions, 0);
    assert.equal(
      (await countPendingForUser(userA, instA, baseMs)).totalEntries,
      0
    );

    // 3. Offline flush preserves pending changes until explicitly discarded
    await enqueueStudentMutation({
      userId: userA,
      institutionId: instA,
      sessionId: "ses-offline-1",
      studentId: "stu-2",
      status: "late",
      clientRevision: 2,
      nowMs: baseMs,
    });
    setOnline(false);
    const offlineFlush = await flushAllPendingSessionsForUserDetailed(userA, {
      institutionId: instA,
      nowMs: baseMs,
    });
    assert.equal(offlineFlush.remainingSessions, 1);
    assert.equal(offlineFlush.networkOrServerFailed, true);
    assert.equal(offlineFlush.authExpired, false);
    assert.equal(
      (
        await readSessionQueue(userA, "ses-offline-1", {
          institutionId: instA,
          nowMs: baseMs,
        })
      ).mutations.length,
      1
    );

    // Explicit "Discard & Sign Out" wipes userA's IndexedDB entries cleanly
    await purgeUserQueue(userA);
    assert.equal(
      stores
        .get("mutations")!
        .has(buildMutationStorageKey(userA, "ses-offline-1", "stu-2")),
      false
    );
    assert.equal(
      (await countPendingForUser(userA, instA, baseMs)).totalEntries,
      0
    );

    // 4. Expired/revoked session (401) purges unrecoverable queue to protect student data
    setOnline(true);
    await enqueueStudentMutation({
      userId: userA,
      institutionId: instA,
      sessionId: "ses-expired-auth",
      studentId: "stu-3",
      status: "absent",
      clientRevision: 1,
      nowMs: baseMs,
    });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
      })) as typeof fetch;

    const expiredRes = await flushAllPendingSessionsForUserDetailed(userA, {
      institutionId: instA,
      nowMs: baseMs,
    });
    assert.equal(expiredRes.authExpired, true);
    assert.equal(expiredRes.remainingSessions, 0);
    assert.equal(stores.get("mutations")!.size, 0);

    // 5. Foreign-user and foreign-institution switching scrubs foreign queues immediately
    await enqueueStudentMutation({
      userId: userA,
      institutionId: instA,
      sessionId: "ses-shared",
      studentId: "stu-4",
      status: "absent",
      clientRevision: 1,
      nowMs: baseMs,
    });
    await enqueueConfirmIntent({
      userId: userB,
      institutionId: instA,
      sessionId: "ses-wrong-inst",
      nowMs: baseMs,
    });
    await enqueueStudentMutation({
      userId: userB,
      institutionId: instB,
      sessionId: "ses-valid-b",
      studentId: "stu-5",
      status: "excused",
      clientRevision: 1,
      nowMs: baseMs,
    });

    await purgeForeignUserQueues(userB, instB);
    assert.equal(
      stores
        .get("mutations")!
        .has(buildMutationStorageKey(userA, "ses-shared", "stu-4")),
      false
    );
    assert.equal(
      stores
        .get("confirms")!
        .has(buildConfirmStorageKey(userB, "ses-wrong-inst")),
      false
    );
    assert.equal(
      stores
        .get("mutations")!
        .has(buildMutationStorageKey(userB, "ses-valid-b", "stu-5")),
      true
    );

    // 6. Stale entries past 24h TTL are automatically purged
    const evicted = await purgeExpiredQueueEntries(
      baseMs + MAX_OFFLINE_QUEUE_AGE_MS + 10_000
    );
    assert.ok(evicted >= 1);
    assert.equal(
      stores
        .get("mutations")!
        .has(buildMutationStorageKey(userB, "ses-valid-b", "stu-5")),
      false
    );
  } finally {
    await purgeExpiredQueueEntries(Number.MAX_SAFE_INTEGER);
    (globalThis as { indexedDB?: unknown }).indexedDB = prevIdb;
    globalThis.fetch = prevFetch;
    if (origNavDesc) {
      Object.defineProperty(globalThis, "navigator", origNavDesc);
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }
  }
});
