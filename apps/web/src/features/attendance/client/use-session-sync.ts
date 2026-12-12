// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AcademicStatus } from "@/features/attendance/metrics";
import type { SessionLifecycle } from "@/features/attendance/session-lifecycle";
import {
  applyPendingOverlay,
  buildMutationStorageKey,
  coalesceQueuedMutations,
  computeRetryBackoffMs,
  type DirectAttendanceStatus,
  type QueuedConfirmIntent,
  type QueuedStudentMutation,
  reconcileAckedMutations,
} from "@/features/attendance/sync-math";
import {
  acknowledgeSessionBatch,
  clearSessionQueue,
  createClientUuid,
  enqueueConfirmIntent,
  enqueueStudentMutation,
  purgeForeignUserQueues,
  purgeUserQueue,
  readSessionQueue,
} from "@/features/attendance/client/attendance-sync-queue";
import type {
  StoredPeriodSession,
  StoredRevision,
} from "@/features/attendance/types";
import type { PublicUser } from "@/features/auth/types";

export interface SessionDetailPayload {
  session: StoredPeriodSession;
  lifecycle: SessionLifecycle;
  editableUntilIso: string;
  verifiedAtIso: string | null;
  institutionTimezone?: string;
  classroom: { id: string; code: string; name: string };
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  canEditDirect: boolean;
  canEditDraft?: boolean;
  canConfirm: boolean;
  canAmend: boolean;
  revisions: StoredRevision[];
  serverTimeIso: string;
}

export type SyncDisplayState =
  | "saved"
  | "saving"
  | "offline"
  | "error"
  | "locked";

const SYNC_DEBOUNCE_MS = 350;

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

export function useSessionSync(params: {
  sessionId: string;
  onUnauthorized: () => void;
  onStudentRedirect: () => void;
}) {
  const { sessionId, onUnauthorized, onStudentRedirect } = params;

  const [user, setUser] = useState<PublicUser | null>(null);
  const [detail, setDetail] = useState<SessionDetailPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingMutations, setPendingMutations] = useState<QueuedStudentMutation[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<QueuedConfirmIntent | null>(null);
  const [syncPhase, setSyncPhase] = useState<"idle" | "saving" | "error">("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const [busyMutation, setBusyMutation] = useState<boolean>(false);

  const userRef = useRef<PublicUser | null>(null);
  const detailRef = useRef<SessionDetailPayload | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingFlushRef = useRef<boolean>(false);
  const retryAttemptRef = useRef<number>(0);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const refreshQueueFromStorage = useCallback(
    async (uid: string, instId?: string) => {
      const { mutations, confirmIntent } = await readSessionQueue(
        uid,
        sessionId,
        { institutionId: instId }
      );
      setPendingMutations(mutations);
      setPendingConfirm(confirmIntent);
      return { mutations, confirmIntent };
    },
    [sessionId]
  );

  const flushRef = useRef<() => Promise<void>>(async () => {});

  const scheduleFlush = useCallback((delayMs: number) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void flushRef.current();
    }, delayMs);
  }, []);

  const flushNow = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;

    if (inFlightRef.current) {
      pendingFlushRef.current = true;
      return;
    }

    const { mutations, confirmIntent } = await readSessionQueue(
      activeUser.id,
      sessionId,
      { institutionId: activeUser.institutionId }
    );
    setPendingMutations(mutations);
    setPendingConfirm(confirmIntent);

    if (mutations.length === 0 && !confirmIntent) {
      setSyncPhase("idle");
      setSyncError(null);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return;
    }

    if (detailRef.current?.lifecycle === "locked") {
      await clearSessionQueue(activeUser.id, sessionId);
      setPendingMutations([]);
      setPendingConfirm(null);
      setSyncPhase("idle");
      return;
    }

    inFlightRef.current = true;
    setSyncPhase("saving");
    setSyncError(null);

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

      const data = await res.json().catch(() => null);

      if (res.ok && data) {
        await acknowledgeSessionBatch({
          userId: activeUser.id,
          sessionId,
          ackedMutations: mutations,
          ackedConfirmIntentId: confirmIntent?.intentId,
        });
        const remaining = await readSessionQueue(activeUser.id, sessionId, {
          institutionId: activeUser.institutionId,
        });
        setPendingMutations((prev) =>
          remaining.mutations.length > 0
            ? remaining.mutations
            : reconcileAckedMutations(prev, mutations)
        );
        setPendingConfirm(remaining.confirmIntent);
        setDetail(data as SessionDetailPayload);
        retryAttemptRef.current = 0;
        setSyncPhase("idle");
        setSyncError(null);

        if (remaining.mutations.length > 0 || remaining.confirmIntent) {
          pendingFlushRef.current = true;
        }
      } else if (res.status === 401) {
        await purgeUserQueue(activeUser.id);
        setPendingMutations([]);
        setPendingConfirm(null);
        setSyncPhase("error");
        setSyncError(
          "Session expired — unsynced local queue cleared for privacy. Sign in again."
        );
        onUnauthorized();
      } else if (res.status === 409) {
        if (data?.code === "SESSION_LOCKED" || data?.code === "SESSION_CANCELLED") {
          await clearSessionQueue(activeUser.id, sessionId);
          setPendingMutations([]);
          setPendingConfirm(null);
          if (data?.detail) {
            setDetail(data.detail as SessionDetailPayload);
          }
          setSyncPhase("idle");
          setSyncError(data?.error ?? null);
        } else {
          if (data?.detail) {
            setDetail(data.detail as SessionDetailPayload);
          }
          setSyncPhase("error");
          setSyncError(data?.error ?? "Sync conflict — tap Retry");
        }
      } else {
        setSyncPhase("error");
        setSyncError(data?.error ?? "Sync failed");
        const nextDelay = computeRetryBackoffMs(++retryAttemptRef.current);
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          void flushRef.current();
        }, nextDelay);
      }
    } catch {
      const online =
        typeof navigator === "undefined" ? true : navigator.onLine;
      if (online) {
        setSyncPhase("error");
        setSyncError("Network error while saving");
        const nextDelay = computeRetryBackoffMs(++retryAttemptRef.current);
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          void flushRef.current();
        }, nextDelay);
      }
    } finally {
      inFlightRef.current = false;
      if (pendingFlushRef.current) {
        pendingFlushRef.current = false;
        scheduleFlush(60);
      }
    }
  }, [onUnauthorized, scheduleFlush, sessionId]);

  useEffect(() => {
    flushRef.current = flushNow;
  }, [flushNow]);

  // Network & visibility lifecycle recovery
  useEffect(() => {
    const syncNetwork = () => {
      const online = typeof navigator === "undefined" ? true : navigator.onLine;
      if (online) {
        retryAttemptRef.current = 0;
        scheduleFlush(50);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncNetwork();
      }
    };

    window.addEventListener("online", syncNetwork);
    window.addEventListener("focus", syncNetwork);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("online", syncNetwork);
      window.removeEventListener("focus", syncNetwork);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [scheduleFlush]);

  // Initial load of auth + server session + IndexedDB offline queue for (userId, sessionId)
  useEffect(() => {
    let cancelled = false;

    async function load() {
      const authRes = await fetch("/api/v1/auth/me");
      if (!authRes.ok || cancelled) {
        if (authRes.status === 401 && !cancelled) {
          onUnauthorized();
        }
        return;
      }
      const authData = await authRes.json();
      if (!authData.user) {
        onUnauthorized();
        return;
      }
      const authedUser = authData.user as PublicUser;
      if (authedUser.role === "student") {
        onStudentRedirect();
        return;
      }
      await purgeForeignUserQueues(authedUser.id, authedUser.institutionId);
      if (cancelled) return;
      setUser(authedUser);
      userRef.current = authedUser;

      const sessRes = await fetch(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}`
      );
      if (cancelled) return;
      if (sessRes.status === 401) {
        await purgeUserQueue(authedUser.id);
        onUnauthorized();
        return;
      }
      const sessData = await sessRes.json().catch(() => null);
      if (!sessRes.ok || !sessData) {
        setLoadError(sessData?.error ?? "Failed to load attendance session");
        return;
      }
      setDetail(sessData as SessionDetailPayload);
      detailRef.current = sessData as SessionDetailPayload;
      setLoadError(null);

      const { mutations, confirmIntent } = await refreshQueueFromStorage(
        authedUser.id,
        authedUser.institutionId
      );
      if (!cancelled && (mutations.length > 0 || confirmIntent)) {
        scheduleFlush(100);
      }
    }

    void load();
    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [clearTimers, onStudentRedirect, onUnauthorized, refreshQueueFromStorage, scheduleFlush, sessionId]);

  const reloadDetail = useCallback(async () => {
    const sessRes = await fetch(
      `/api/v1/sessions/${encodeURIComponent(sessionId)}`
    );
    if (!sessRes.ok) return null;
    const sessData = (await sessRes.json()) as SessionDetailPayload;
    setDetail(sessData);
    detailRef.current = sessData;
    return sessData;
  }, [sessionId]);

  const effectiveStatuses = useMemo<Record<string, AcademicStatus>>(() => {
    if (!detail || !user) return {};
    return applyPendingOverlay({
      userId: user.id,
      institutionId: user.institutionId,
      sessionId,
      snapshot: detail.session.snapshot,
      serverRecords: detail.session.records,
      pendingMutations,
    });
  }, [detail, pendingMutations, sessionId, user]);

  const effectiveLifecycle = useMemo<SessionLifecycle>(() => {
    if (!detail) return "not_taken";
    if (detail.lifecycle === "locked" || detail.lifecycle === "cancelled") {
      return detail.lifecycle;
    }
    if (pendingConfirm || detail.lifecycle === "recorded") {
      return "recorded";
    }
    if (pendingMutations.length > 0 || detail.lifecycle === "in_progress") {
      return "in_progress";
    }
    return "not_taken";
  }, [detail, pendingConfirm, pendingMutations.length]);

  const syncDisplayState = useMemo<SyncDisplayState>(() => {
    if (effectiveLifecycle === "locked") return "locked";
    const hasPending =
      pendingMutations.length > 0 || pendingConfirm !== null;
    if (!isOnline) return "offline";
    if (syncPhase === "error") return "error";
    if (syncPhase === "saving" || hasPending) return "saving";
    return "saved";
  }, [
    effectiveLifecycle,
    isOnline,
    pendingConfirm,
    pendingMutations.length,
    syncPhase,
  ]);

  const queueStudentStatus = useCallback(
    (studentId: string, nextStatus: DirectAttendanceStatus) => {
      const activeUser = userRef.current;
      const activeDetail = detailRef.current;
      if (!activeUser || !activeDetail?.canEditDirect) return;

      const serverRec = activeDetail.session.records[studentId];
      const clientRevision = serverRec?.revision ?? 1;

      const nowMs = Date.now();
      const optimisticItem: QueuedStudentMutation = {
        key: buildMutationStorageKey(activeUser.id, sessionId, studentId),
        userId: activeUser.id,
        institutionId: activeUser.institutionId,
        sessionId,
        studentId,
        mutationId: createClientUuid(),
        status: nextStatus,
        clientRevision,
        clientTimestampMs: nowMs,
        createdAtMs: nowMs,
      };

      setPendingMutations((prev) => coalesceQueuedMutations(prev, optimisticItem));
      setSyncError(null);
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryAttemptRef.current = 0;

      void enqueueStudentMutation({
        userId: activeUser.id,
        institutionId: activeUser.institutionId,
        sessionId,
        studentId,
        status: nextStatus,
        clientRevision,
        nowMs,
      }).then((persistedItem) => {
        setPendingMutations((prev) => {
          const existing = prev.find((m) => m.key === persistedItem.key);
          if (existing && existing.clientTimestampMs > persistedItem.clientTimestampMs) {
            return prev;
          }
          return coalesceQueuedMutations(prev, persistedItem);
        });
        scheduleFlush(SYNC_DEBOUNCE_MS);
      });
    },
    [scheduleFlush, sessionId]
  );

  const togglePresentAbsent = useCallback(
    (studentId: string) => {
      const current = effectiveStatuses[studentId] ?? "present";
      queueStudentStatus(studentId, current === "absent" ? "present" : "absent");
    },
    [effectiveStatuses, queueStudentStatus]
  );

  const confirmSession = useCallback(async () => {
    const activeUser = userRef.current;
    const activeDetail = detailRef.current;
    if (!activeUser || !activeDetail?.canConfirm) return;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    retryAttemptRef.current = 0;
    const intent = await enqueueConfirmIntent({
      userId: activeUser.id,
      institutionId: activeUser.institutionId,
      sessionId,
    });
    setPendingConfirm(intent);
    await flushNow();
  }, [flushNow, sessionId]);

  const markAllPresent = useCallback(() => {
    const activeUser = userRef.current;
    const activeDetail = detailRef.current;
    if (!activeUser || !activeDetail?.canEditDirect) return;

    const toChange = activeDetail.session.snapshot.filter(
      (stu) => (effectiveStatuses[stu.studentId] ?? "present") !== "present"
    );
    if (toChange.length === 0) return;

    for (const stu of toChange) {
      queueStudentStatus(stu.studentId, "present");
    }
  }, [effectiveStatuses, queueStudentStatus]);

  const retrySync = useCallback(() => {
    retryAttemptRef.current = 0;
    setSyncError(null);
    void flushNow();
  }, [flushNow]);

  const submitAmendment = useCallback(
    async (input: {
      studentId: string;
      newStatus: Exclude<AcademicStatus, "pending">;
      reason: string;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      setBusyMutation(true);
      try {
        const res = await fetch(
          `/api/v1/sessions/${encodeURIComponent(sessionId)}/amendments`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          return { ok: false, error: data?.error ?? "Amendment failed" };
        }
        await reloadDetail();
        return { ok: true };
      } finally {
        setBusyMutation(false);
      }
    },
    [reloadDetail, sessionId]
  );

  return {
    user,
    detail,
    loadError,
    effectiveStatuses,
    effectiveLifecycle,
    syncDisplayState,
    syncError,
    isOnline,
    pendingCount: pendingMutations.length + (pendingConfirm ? 1 : 0),
    busyMutation,
    togglePresentAbsent,
    queueStudentStatus,
    confirmSession,
    markAllPresent,
    retrySync,
    submitAmendment,
    reloadDetail,
  };
}
