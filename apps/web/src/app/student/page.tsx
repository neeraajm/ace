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
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Home,
  RefreshCw,
  WifiOff,
  XCircle,
} from "lucide-react";
import { AppShell, type ShellNavItem } from "@/components/layout/AppShell";
import { AttendanceCalendar } from "@/features/attendance/components/student/AttendanceCalendar";
import { AttendanceOverviewCard } from "@/features/attendance/components/student/AttendanceOverviewCard";
import { DailyAttendanceBreakdown } from "@/features/attendance/components/student/DailyAttendanceBreakdown";
import { HomeLiveCard } from "@/features/attendance/components/student/HomeLiveCard";
import { StudentProfileView } from "@/features/profile/components/StudentProfileView";
import { StudentStatsView } from "@/features/attendance/components/student/stats/StudentStatsView";
import { TimetableTimeline } from "@/features/timetable/components/TimetableTimeline";
import { TodayAttendanceCard } from "@/features/attendance/components/student/TodayAttendanceCard";
import {
  type CalendarDayItem,
  formatReadableDate,
  type StudentPortalPayload,
} from "@/features/attendance/components/student/types";
import {
  computeClassesNeededForTarget,
  DEFAULT_REQUIRED_ATTENDANCE_PERCENT,
  DEFAULT_WARNING_MARGIN_PERCENT,
} from "@/features/attendance/metrics";
import {
  buildStudentDayTimeline,
  canShiftCalendarMonth,
  clampCalendarDateToRange,
  clampCalendarMonthToRange,
  formatStudentSubjectLabel,
  resolveActiveTimetableHourSeq,
  resolveStudentHomeCardState,
} from "@/features/timetable/schedule-resolver";
import {
  getInstitutionalDateString,
  getInstitutionalMinutesOfDay,
  getInstitutionalSecondsOfDay,
  isValidIanaTimeZone,
} from "@/lib/time/institutional-time";
import type { PublicUser } from "@/features/auth/types";
import { readJsonSafely } from "@/lib/http";
import {
  purgeForeignUserQueues,
  purgeUserQueue,
} from "@/features/attendance/client/attendance-sync-queue";

const SHOW_BREAKS_STORAGE_KEY = "ace_timetable_show_breaks_v1";
const SHOW_BREAKS_EVENT = "ace:show-breaks-change";
const MIN_BACKGROUND_REFRESH_MS = 10_000;

function subscribeShowBreaksPreference(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(SHOW_BREAKS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SHOW_BREAKS_EVENT, callback);
  };
}

function getShowBreaksClientSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SHOW_BREAKS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function getShowBreaksServerSnapshot(): boolean {
  return false;
}

function saveShowBreaksPreference(next: boolean): void {
  try {
    window.localStorage.setItem(SHOW_BREAKS_STORAGE_KEY, next ? "true" : "false");
  } catch {
    // Non-fatal in private / restricted storage
  }
  window.dispatchEvent(new Event(SHOW_BREAKS_EVENT));
}

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineClientSnapshot(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

function getOnlineServerSnapshot(): boolean {
  return true;
}

const TIMETABLE_DAYS = [
  { dow: 1, short: "MON", full: "Monday" },
  { dow: 2, short: "TUE", full: "Tuesday" },
  { dow: 3, short: "WED", full: "Wednesday" },
  { dow: 4, short: "THU", full: "Thursday" },
  { dow: 5, short: "FRI", full: "Friday" },
] as const;

function getDefaultWeekdayFromDate(dateStr?: string): number {
  if (!dateStr) return 1;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return 1;
  const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return dow >= 1 && dow <= 5 ? dow : 1;
}

interface ContextualAlert {
  id: string;
  tone: "danger" | "warning" | "info" | "success";
  title: string;
  detail: string;
  actionDate?: string;
}

export default function StudentPortalPage() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [portal, setPortal] = useState<StudentPortalPayload | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);
  const [portalError, setPortalError] = useState<string | null>(null);

  const [month, setMonth] = useState("");
  const [calendarDirection, setCalendarDirection] = useState<
    "forward" | "backward" | null
  >(null);
  const [calendarDays, setCalendarDays] = useState<CalendarDayItem[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  const [previewMonthDays, setPreviewMonthDays] = useState<CalendarDayItem[]>([]);
  const [previewMonthLoading, setPreviewMonthLoading] = useState(true);
  const [previewMonthError, setPreviewMonthError] = useState<string | null>(null);

  const [selectedDay, setSelectedDay] = useState<CalendarDayItem | null>(null);
  const [activeTab, setActiveTab] = useState<
    "home" | "calendar" | "timetable" | "stats" | "profile"
  >("home");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readAlertIds, setReadAlertIds] = useState<Record<string, boolean>>({});
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [selectedWeekday, setSelectedWeekday] = useState<number | null>(null);
  const [expandedRuleIds, setExpandedRuleIds] = useState<
    Record<string, boolean>
  >({});

  const showBreaks = useSyncExternalStore(
    subscribeShowBreaksPreference,
    getShowBreaksClientSnapshot,
    getShowBreaksServerSnapshot,
  );
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineClientSnapshot,
    getOnlineServerSnapshot,
  );

  const [nowClock, setNowClock] = useState<{
    minutes: number;
    seconds: number;
  } | null>(null);

  const serverClockOffsetMsRef = useRef(0);
  const lastSyncAtRef = useRef(0);
  const loadedCalendarMonthRef = useRef("");
  const pendingSelectDateRef = useRef<string | null>(null);
  const monthCacheRef = useRef<Record<string, CalendarDayItem[]>>({});
  const mountedRef = useRef(true);
  const activeTabMonthRef = useRef("");
  const currentAcademicDateRef = useRef("");
  const institutionTimezoneRef = useRef("");

  useEffect(() => {
    activeTabMonthRef.current = month;
  }, [month]);

  useEffect(() => {
    currentAcademicDateRef.current =
      portal?.todayDate ?? portal?.todayKolkata ?? "";
    institutionTimezoneRef.current =
      portal?.institutionTimezone ?? portal?.institution?.timezone ?? "";
  }, [portal]);

  const computeSyncedClock = useCallback(() => {
    const tz = institutionTimezoneRef.current;
    if (!tz || !isValidIanaTimeZone(tz)) {
      return null;
    }
    const syncedDate = new Date(Date.now() + serverClockOffsetMsRef.current);
    return {
      minutes: getInstitutionalMinutesOfDay(syncedDate, tz),
      seconds: getInstitutionalSecondsOfDay(syncedDate, tz),
    };
  }, []);

  const fetchCalendarMonth = useCallback(
    async (targetMonth: string, currentMonth: string) => {
      try {
        const calRes = await fetch(
          `/api/v1/me/calendar?month=${encodeURIComponent(targetMonth)}`,
        );
        if (!mountedRef.current) return;
        if (!calRes.ok) {
          const msg = "Could not load monthly attendance.";
          if (targetMonth === currentMonth) {
            setPreviewMonthError(msg);
            setPreviewMonthLoading(false);
          }
          if (activeTabMonthRef.current === targetMonth) {
            setCalendarError(msg);
            setCalendarLoading(false);
          }
          return;
        }
        const calData = (await calRes.json()) as { days?: CalendarDayItem[] };
        if (!mountedRef.current) return;
        const days = calData.days ?? [];
        monthCacheRef.current[targetMonth] = days;

        if (targetMonth === currentMonth) {
          setPreviewMonthDays(days);
          setPreviewMonthError(null);
          setPreviewMonthLoading(false);
        }

        const effectiveMonth = activeTabMonthRef.current || targetMonth;
        if (effectiveMonth === targetMonth) {
          loadedCalendarMonthRef.current = targetMonth;
          setCalendarDays(days);
          setCalendarError(null);
          setCalendarLoading(false);
          const wantedDate = pendingSelectDateRef.current;
          pendingSelectDateRef.current = null;
          setSelectedDay((prev) => {
            if (wantedDate) {
              const target = days.find((d) => d.academicDate === wantedDate);
              if (target) return target;
            }
            if (prev) {
              const refreshed = days.find(
                (d) => d.academicDate === prev.academicDate,
              );
              if (refreshed) return refreshed;
            }
            const todayDate = currentAcademicDateRef.current;
            return (
              days.find((d) => d.academicDate === todayDate) ?? days[0] ?? null
            );
          });
        }
      } catch {
        if (!mountedRef.current) return;
        const msg = "Offline or network error loading calendar.";
        if (targetMonth === currentMonth) {
          setPreviewMonthError(msg);
          setPreviewMonthLoading(false);
        }
        if (activeTabMonthRef.current === targetMonth) {
          setCalendarError(msg);
          setCalendarLoading(false);
        }
      }
    },
    [],
  );

  const syncPortalData = useCallback(
    async (opts?: { force?: boolean; checkAuth?: boolean }) => {
      const nowMs = Date.now();
      if (
        !opts?.force &&
        nowMs - lastSyncAtRef.current < MIN_BACKGROUND_REFRESH_MS
      ) {
        return;
      }
      lastSyncAtRef.current = nowMs;

      try {
        if (opts?.checkAuth) {
          const authRes = await fetch("/api/v1/auth/me");
          if (!mountedRef.current) return;
          if (!authRes.ok) {
            setPortalError("Unable to verify session. Please retry.");
            setPortalLoading(false);
            setPreviewMonthLoading(false);
            return;
          }
          const authData = await readJsonSafely<{ user?: PublicUser | null }>(authRes);
          if (!authData?.user) {
            router.replace("/login");
            return;
          }
          if (authData.user.role !== "student") {
            router.replace(
              authData.user.isClassTeacher || authData.user.role === "admin"
                ? "/class-teacher"
                : "/teach",
            );
            return;
          }
          await purgeForeignUserQueues(
            authData.user.id,
            authData.user.institutionId
          );
          if (!mountedRef.current) return;
          setUser(authData.user);
        }

        const attRes = await fetch("/api/v1/me/attendance");
        if (!mountedRef.current) return;
        if (!attRes.ok) {
          if (attRes.status === 401) {
            router.replace("/login");
            return;
          }
          setPortalError("Could not refresh attendance data.");
          setPortalLoading(false);
          setPreviewMonthLoading(false);
          return;
        }

        const attData = await readJsonSafely<StudentPortalPayload>(attRes);
        if (!mountedRef.current || !attData) {
          if (mountedRef.current && !attData) {
            setPortalError("Received empty attendance response.");
            setPortalLoading(false);
            setPreviewMonthLoading(false);
          }
          return;
        }

        if (attData.serverNowIso) {
          const parsedServer = Date.parse(attData.serverNowIso);
          if (!Number.isNaN(parsedServer)) {
            serverClockOffsetMsRef.current = parsedServer - Date.now();
          }
        }

        const resolvedToday = attData.todayDate ?? attData.todayKolkata;
        const resolvedTz =
          attData.institutionTimezone ?? attData.institution?.timezone ?? "";
        currentAcademicDateRef.current = resolvedToday;
        institutionTimezoneRef.current = resolvedTz;

        setPortal(attData);
        setPortalError(null);
        setPortalLoading(false);
        setNowClock(computeSyncedClock());
        monthCacheRef.current = {};

        const currentMonth = resolvedToday.slice(0, 7);
        const tabMonth = activeTabMonthRef.current || currentMonth;
        if (!activeTabMonthRef.current) {
          activeTabMonthRef.current = currentMonth;
          setMonth(currentMonth);
        }

        await fetchCalendarMonth(currentMonth, currentMonth);
        if (tabMonth !== currentMonth) {
          await fetchCalendarMonth(tabMonth, currentMonth);
        }
      } catch {
        if (!mountedRef.current) return;
        setPortalError("Connection unavailable. Showing last saved data.");
        setPortalLoading(false);
        setPreviewMonthLoading(false);
      }
    },
    [computeSyncedClock, fetchCalendarMonth, router],
  );

  // Initial auth + portal hydration
  useEffect(() => {
    mountedRef.current = true;
    void Promise.resolve().then(() => {
      if (mountedRef.current) {
        void syncPortalData({ force: true, checkAuth: true });
      }
    });
    return () => {
      mountedRef.current = false;
    };
  }, [syncPortalData]);

  // Live clock tick + background resume resynchronization
  useEffect(() => {
    const tickTimer = setInterval(() => {
      if (!mountedRef.current) return;
      setNowClock(computeSyncedClock());
      const tz = institutionTimezoneRef.current;
      if (tz && isValidIanaTimeZone(tz)) {
        const syncedDate = new Date(
          Date.now() + serverClockOffsetMsRef.current,
        );
        const institutionDay = getInstitutionalDateString(syncedDate, tz);
        if (
          currentAcademicDateRef.current &&
          institutionDay !== currentAcademicDateRef.current
        ) {
          void syncPortalData({ force: true });
        }
      }
    }, 10_000);

    const handleResume = () => {
      setNowClock(computeSyncedClock());
      if (document.visibilityState === "visible") {
        void syncPortalData();
      }
    };

    const handleOnline = () => {
      setNowClock(computeSyncedClock());
      void syncPortalData({ force: true });
    };

    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    window.addEventListener("online", handleOnline);

    return () => {
      clearInterval(tickTimer);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
      window.removeEventListener("online", handleOnline);
    };
  }, [computeSyncedClock, syncPortalData]);

  // Fetch non-current months when user shifts Calendar month
  const effectiveTodayDate = portal?.todayDate ?? portal?.todayKolkata ?? "";
  const effectiveTimezone =
    portal?.institutionTimezone ?? portal?.institution?.timezone ?? "";

  useEffect(() => {
    if (!portal || !month) return;
    if (loadedCalendarMonthRef.current === month) return;
    const currentMonth = (portal.todayDate ?? portal.todayKolkata).slice(0, 7);
    void fetchCalendarMonth(month, currentMonth);
  }, [fetchCalendarMonth, month, portal]);

  const currentMonth = effectiveTodayDate.slice(0, 7);

  const shiftMonth = (delta: number) => {
    if (!effectiveTodayDate) return;
    const base = clampCalendarMonthToRange(
      month || currentMonth,
      effectiveTodayDate,
      effectiveTimezone,
    );
    if (
      !canShiftCalendarMonth(base, delta, effectiveTodayDate, effectiveTimezone)
    ) {
      return;
    }
    const [y, m] = base.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    const nextMonth = clampCalendarMonthToRange(
      dt.toISOString().slice(0, 7),
      effectiveTodayDate,
      effectiveTimezone,
    );
    const cachedDays =
      nextMonth === currentMonth && previewMonthDays.length > 0
        ? previewMonthDays
        : monthCacheRef.current[nextMonth];

    setSelectedDay(null);
    setCalendarError(null);
    setCalendarDirection(delta < 0 ? "backward" : "forward");
    if (cachedDays && cachedDays.length > 0) {
      loadedCalendarMonthRef.current = nextMonth;
      setCalendarDays(cachedDays);
      setCalendarLoading(false);
      const todayItem = cachedDays.find(
        (d) => d.academicDate === effectiveTodayDate,
      );
      setSelectedDay(todayItem ?? cachedDays[0] ?? null);
    } else {
      setCalendarDays([]);
      setCalendarLoading(true);
    }
    setMonth(nextMonth);
  };

  const openDateInCalendar = useCallback(
    (dateStr?: string, knownDay?: CalendarDayItem) => {
      if (!dateStr) {
        setActiveTab("calendar");
        return;
      }
      const safeDate =
        effectiveTodayDate || effectiveTimezone
          ? clampCalendarDateToRange(
              dateStr,
              effectiveTodayDate || undefined,
              effectiveTimezone || undefined,
            )
          : dateStr;
      const targetMonth = safeDate.slice(0, 7);
      const cachedDays =
        targetMonth === currentMonth && previewMonthDays.length > 0
          ? previewMonthDays
          : targetMonth === month && calendarDays.length > 0
            ? calendarDays
            : monthCacheRef.current[targetMonth];
      const matched =
        knownDay && knownDay.academicDate === safeDate
          ? knownDay
          : cachedDays?.find((d) => d.academicDate === safeDate) ?? null;

      if (cachedDays && cachedDays.length > 0) {
        loadedCalendarMonthRef.current = targetMonth;
        setCalendarDays(cachedDays);
        setCalendarError(null);
        setCalendarLoading(false);
        setSelectedDay(matched ?? cachedDays[0] ?? null);
      } else {
        pendingSelectDateRef.current = safeDate;
        setSelectedDay(null);
        setCalendarDays([]);
        setCalendarError(null);
        setCalendarLoading(true);
      }

      if (targetMonth && targetMonth !== month) {
        setCalendarDirection(
          month && targetMonth > month ? "forward" : "backward",
        );
        activeTabMonthRef.current = targetMonth;
        setMonth(targetMonth);
      } else {
        setCalendarDirection(null);
      }
      setActiveTab("calendar");
    },
    [
      calendarDays,
      currentMonth,
      effectiveTimezone,
      effectiveTodayDate,
      month,
      previewMonthDays,
    ],
  );

  const handleLogout = async () => {
    setLogoutBusy(true);
    setLogoutError(null);
    try {
      if (user?.id) {
        await purgeUserQueue(user.id);
      }
      const res = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) {
        setLogoutError("Unable to sign out right now. Please retry.");
        setLogoutBusy(false);
        return;
      }
      // Clear user-specific in-memory data while preserving device preferences.
      monthCacheRef.current = {};
      pendingSelectDateRef.current = null;
      loadedCalendarMonthRef.current = "";
      setPortal(null);
      setUser(null);
      setCalendarDays([]);
      setPreviewMonthDays([]);
      setSelectedDay(null);
      setReadAlertIds({});
      setNotificationsOpen(false);
      router.replace("/login");
      router.refresh();
    } catch {
      setLogoutError("Network error while signing out. Please retry.");
      setLogoutBusy(false);
    }
  };

  const activeWeekday =
    selectedWeekday ?? getDefaultWeekdayFromDate(effectiveTodayDate || undefined);

  const selectedDayTimeline = useMemo(() => {
    const dayRules = (portal?.weeklyRules ?? []).filter(
      (r) => r.dayOfWeek === activeWeekday,
    );
    return buildStudentDayTimeline(dayRules, { includeBreaks: showBreaks });
  }, [portal, activeWeekday, showBreaks]);

  const toggleRuleExpanded = (ruleId: string) => {
    setExpandedRuleIds((prev) => ({
      ...prev,
      [ruleId]: !prev[ruleId],
    }));
  };

  const homeCardState = useMemo(() => {
    if (!portal || !nowClock) return null;
    const todayDate = portal.todayDate ?? portal.todayKolkata;
    return resolveStudentHomeCardState({
      todayDate,
      nowMinutes: nowClock.minutes,
      nowSeconds: nowClock.seconds,
      todayHoliday: portal.todayHoliday,
      todayHolidayReason: portal.todayHolidayReason,
      todayPeriods: portal.todayPeriods,
      weeklyRules: portal.weeklyRules,
    });
  }, [nowClock, portal]);

  const activeTimetableHourSeq = useMemo(
    () =>
      portal
        ? resolveActiveTimetableHourSeq({
            todayDate: portal.todayDate ?? portal.todayKolkata,
            selectedWeekday: activeWeekday,
            homeCardState,
          })
        : null,
    [activeWeekday, homeCardState, portal],
  );

  const requiredPercent =
    portal?.attendancePolicy?.requiredPercentage ??
    DEFAULT_REQUIRED_ATTENDANCE_PERCENT;
  const warningMargin =
    portal?.attendancePolicy?.warningMargin ?? DEFAULT_WARNING_MARGIN_PERCENT;

  const contextualAlerts = useMemo<ContextualAlert[]>(() => {
    if (!portal) return [];
    const alerts: ContextualAlert[] = [];

    // 1. Subjects below target threshold (with exact classes needed)
    for (const sub of portal.bySubject) {
      const pct = sub.summary.percentage;
      if (pct !== null && pct < requiredPercent) {
        const needed = computeClassesNeededForTarget(
          sub.summary.attendedEquivalent,
          sub.summary.eligibleConducted,
          requiredPercent,
        );
        const subInfo = formatStudentSubjectLabel({
          subjectCode: sub.code,
          subjectName: sub.name,
          shortLabel: sub.shortLabel,
        });
        alerts.push({
          id: `sub-low-${sub.subjectId}`,
          tone: "danger",
          title: `${subInfo.label} attendance is below target (${sub.summary.displayPercentage}).`,
          detail:
            needed > 0
              ? `Attend the next ${needed} class${needed === 1 ? "" : "es"} (${subInfo.detail}) to reach ${requiredPercent}%.`
              : `${subInfo.detail} · Below ${requiredPercent}% requirement.`,
        });
      }
    }

    // 2. Overall below target fallback (when multiple courses sum below target)
    if (
      alerts.length === 0 &&
      portal.overall.percentage !== null &&
      portal.overall.percentage < requiredPercent
    ) {
      const needed = computeClassesNeededForTarget(
        portal.overall.attendedEquivalent,
        portal.overall.eligibleConducted,
        requiredPercent,
      );
      alerts.push({
        id: "overall-low",
        tone: "danger",
        title: `Overall attendance is ${portal.overall.displayPercentage} (below ${requiredPercent}%).`,
        detail:
          needed > 0
            ? `Attend the next ${needed} class${needed === 1 ? "" : "es"} to reach ${requiredPercent}%.`
            : `Attendance needs improvement to reach ${requiredPercent}%.`,
      });
    }

    // 3. Subjects close to falling below threshold
    if (alerts.length < 2) {
      for (const sub of portal.bySubject) {
        const pct = sub.summary.percentage;
        if (
          pct !== null &&
          pct >= requiredPercent &&
          pct < requiredPercent + warningMargin
        ) {
          const subInfo = formatStudentSubjectLabel({
            subjectCode: sub.code,
            subjectName: sub.name,
            shortLabel: sub.shortLabel,
          });
          alerts.push({
            id: `sub-warn-${sub.subjectId}`,
            tone: "warning",
            title: `${subInfo.label} is approaching the ${requiredPercent}% minimum (${sub.summary.displayPercentage}).`,
            detail: subInfo.detail,
          });
          if (alerts.length >= 2) break;
        }
      }
    }

    // 4. Confirmed absence recorded today (tappable -> today's breakdown)
    const todayAbsent = portal.todayPeriods.find(
      (p) => p.status === "absent" && p.sessionId,
    );
    if (todayAbsent && alerts.length < 3) {
      const absSub = formatStudentSubjectLabel(todayAbsent);
      alerts.push({
        id: `today-absent-${todayAbsent.periodSeq}`,
        tone: "info",
        title: `Absent today: Hour ${todayAbsent.periodSeq} · ${absSub.label}`,
        detail: `${absSub.detail} · Tap to view today's breakdown`,
        actionDate: effectiveTodayDate || portal.todayKolkata,
      });
    }

    // 5. Recent correction outcome from teacher/class teacher (last 7 days)
    if (portal.corrections && alerts.length < 3) {
      const resolvedCorrection = portal.corrections.find(
        (c) => c.status === "approved" || c.status === "rejected",
      );
      if (resolvedCorrection) {
        const cSub = formatStudentSubjectLabel(resolvedCorrection);
        alerts.push({
          id: `corr-${resolvedCorrection.id}`,
          tone: resolvedCorrection.status === "approved" ? "success" : "info",
          title: `Correction ${resolvedCorrection.status}: Hour ${resolvedCorrection.periodSeq} · ${cSub.label}`,
          detail:
            resolvedCorrection.resolutionNote ??
            `${formatReadableDate(resolvedCorrection.academicDate)} · ${cSub.detail}`,
          actionDate: resolvedCorrection.academicDate,
        });
      }
    }

    return alerts.slice(0, 3);
  }, [effectiveTodayDate, portal, requiredPercent, warningMargin]);

  const unreadAlertCount = useMemo(
    () => contextualAlerts.filter((alert) => !readAlertIds[alert.id]).length,
    [contextualAlerts, readAlertIds],
  );

  useEffect(() => {
    if (!notificationsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [notificationsOpen]);

  const handleToggleNotifications = () => {
    setNotificationsOpen((prev) => {
      const next = !prev;
      if (next && contextualAlerts.length > 0) {
        setReadAlertIds((current) => {
          const updated = { ...current };
          for (const alert of contextualAlerts) {
            updated[alert.id] = true;
          }
          return updated;
        });
      }
      return next;
    });
  };

  const handleAvatarClick = () => {
    setNotificationsOpen(false);
    if (activeTab !== "profile") {
      setActiveTab("profile");
    }
  };

  const notificationMenu = notificationsOpen ? (
    <>
      <button
        type="button"
        aria-label="Close notifications"
        onClick={() => setNotificationsOpen(false)}
        className="fixed inset-0 z-40 cursor-default bg-transparent"
      />
      <div
        role="dialog"
        aria-label="Notifications"
        className="fixed top-14 right-4 z-50 w-[calc(100vw-2rem)] max-w-xs rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 shadow-lg sm:right-6 dark:border-[#262626] dark:bg-[#111111]"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-bold tracking-wide text-[#52525B] uppercase dark:text-[#9CA3AF]">
            Notifications
          </span>
          {contextualAlerts.length > 0 && (
            <span className="text-[10px] font-medium text-[#52525B] dark:text-[#9CA3AF]">
              {contextualAlerts.length} item
              {contextualAlerts.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {contextualAlerts.length === 0 ? (
          <p className="rounded-xl bg-[#F5F6F8] px-3 py-3 text-center text-xs text-[#52525B] dark:bg-[#1A1A1A] dark:text-[#9CA3AF]">
            You&apos;re all caught up.
          </p>
        ) : (
          <div className="space-y-1.5">
            {contextualAlerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  if (alert.actionDate) {
                    openDateInCalendar(alert.actionDate);
                  } else {
                    setActiveTab("stats");
                  }
                }}
                className="block w-full rounded-xl bg-[#F5F6F8] px-3 py-2 text-left transition hover:bg-[#E5E7EB]/70 dark:bg-[#1A1A1A] dark:hover:bg-[#262626]"
              >
                <div className="text-xs font-semibold leading-snug">
                  {alert.title}
                </div>
                <div className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                  {alert.detail}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  ) : null;

  const bottomNavItems: ShellNavItem[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "calendar", label: "Calendar", icon: CalendarDays },
    { id: "timetable", label: "Timetable", icon: Clock },
    { id: "stats", label: "Stats", icon: BarChart3 },
  ];

  return (
    <AppShell
      user={user}
      variant="student"
      classBadge={
        portal?.classroom.programmeLabel && portal?.classroom.semesterLabel
          ? `${portal.classroom.programmeLabel} · ${portal.classroom.semesterLabel}`
          : portal?.classroom.name
      }
      institutionLabel={portal?.institution?.shortName ?? portal?.institution?.name}
      pendingAlertCount={unreadAlertCount}
      notificationsOpen={notificationsOpen}
      onAlertClick={handleToggleNotifications}
      notificationMenu={notificationMenu}
      onAvatarClick={handleAvatarClick}
      isProfileActive={activeTab === "profile"}
      bottomNavItems={bottomNavItems}
      activeBottomNavId={activeTab}
      onSelectBottomNavId={(id) => {
        setNotificationsOpen(false);
        if (id === "calendar") setCalendarDirection(null);
        setActiveTab(
          id as "home" | "calendar" | "timetable" | "stats" | "profile",
        );
      }}
    >
      <div className="space-y-4">
        {/* Desktop Tab Switcher (mobile uses bottom nav) */}
        <div className="hidden flex-wrap gap-2 sm:flex">
          {bottomNavItems.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  if (t.id === "calendar") setCalendarDirection(null);
                  setActiveTab(
                    t.id as
                      | "home"
                      | "calendar"
                      | "timetable"
                      | "stats"
                      | "profile",
                  );
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                    : "border border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] hover:text-[#111111] dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* ==================== TAB 1: HOME ==================== */}
        {activeTab === "home" && (
          <div className="space-y-3.5">
            {/* Offline or Portal Sync Error Cue */}
            {(!isOnline || portalError) && (
              <div
                role="status"
                className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-xs ${
                  portalError && !portal
                    ? "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#FCA5A5]"
                    : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#92400E] dark:text-[#FBBF24]"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {!isOnline ? (
                    <WifiOff className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate font-medium">
                    {!isOnline
                      ? portal
                        ? "Offline · Showing last saved data"
                        : "You are offline"
                      : portalError}
                  </span>
                </div>
                {portalError && isOnline && (
                  <button
                    type="button"
                    onClick={() => {
                      setPortalLoading(true);
                      setPortalError(null);
                      void syncPortalData({ force: true, checkAuth: !user });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#111111] px-2.5 py-1 text-[10px] font-semibold text-white transition hover:opacity-90 dark:bg-white dark:text-[#111111]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* 1. LIVE Current Hour Card */}
            {(portalLoading || portal) && (
              <HomeLiveCard
                state={homeCardState}
                loading={portalLoading || !portal || homeCardState === null}
              />
            )}

            {/* 2. Today's Attendance */}
            {(portalLoading || portal) && (
              <TodayAttendanceCard
                portal={portal}
                nowMinutesKolkata={nowClock?.minutes ?? null}
                loading={portalLoading || !portal}
                onSelectHour={() => openDateInCalendar(effectiveTodayDate)}
              />
            )}

            {/* 3. Attendance Overview */}
            {(portalLoading || portal) && (
              <AttendanceOverviewCard
                portal={portal}
                loading={portalLoading || !portal}
                onOpenCourses={() => setActiveTab("stats")}
              />
            )}

            {/* 4. Contextual Alerts (only rendered when real alerts apply) */}
            {portal && contextualAlerts.length > 0 && (
              <section aria-label="Attendance alerts" className="space-y-2">
                {contextualAlerts.map((alert) => {
                  const toneClasses =
                    alert.tone === "danger"
                      ? "border-[#EF4444]/30 bg-[#EF4444]/8 text-[#111111] dark:border-[#EF4444]/35 dark:bg-[#EF4444]/10 dark:text-white"
                      : alert.tone === "warning"
                        ? "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#111111] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/12 dark:text-white"
                        : alert.tone === "success"
                          ? "border-[#16A34A]/30 bg-[#16A34A]/8 text-[#111111] dark:border-[#16A34A]/35 dark:bg-[#16A34A]/10 dark:text-white"
                          : "border-[#E5E7EB] bg-[#F5F6F8]/80 text-[#111111] dark:border-[#262626] dark:bg-[#111111] dark:text-white";

                  const iconWrapClasses =
                    alert.tone === "danger"
                      ? "text-[#B91C1C] dark:text-[#F87171]"
                      : alert.tone === "warning"
                        ? "text-[#92400E] dark:text-[#FBBF24]"
                        : alert.tone === "success"
                          ? "text-[#166534] dark:text-[#4ADE80]"
                          : "text-[#52525B] dark:text-[#9CA3AF]";

                  const Icon =
                    alert.tone === "danger" || alert.tone === "warning"
                      ? AlertTriangle
                      : alert.tone === "success"
                        ? CheckCircle2
                        : alert.id.startsWith("corr-")
                          ? XCircle
                          : Bell;

                  const content = (
                    <>
                      <Icon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${iconWrapClasses}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold leading-snug">
                          {alert.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                          {alert.detail}
                        </div>
                      </div>
                      {alert.actionDate && (
                        <ChevronRight
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#52525B]"
                          aria-hidden="true"
                        />
                      )}
                    </>
                  );

                  if (alert.actionDate) {
                    const targetDate = alert.actionDate;
                    return (
                      <button
                        key={alert.id}
                        type="button"
                        onClick={() => openDateInCalendar(targetDate)}
                        className={`flex w-full items-start gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition hover:opacity-95 ${toneClasses}`}
                      >
                        {content}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={alert.id}
                      role="note"
                      className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 ${toneClasses}`}
                    >
                      {content}
                    </div>
                  );
                })}
              </section>
            )}

            {/* 5. THIS MONTH Calendar Preview */}
            {(portalLoading || portal) && (
              <AttendanceCalendar
                mode="preview"
                month={currentMonth}
                todayDate={effectiveTodayDate}
                todayKolkata={effectiveTodayDate}
                institutionTimezone={effectiveTimezone}
                days={previewMonthDays}
                loading={
                  portalLoading ||
                  (previewMonthLoading && previewMonthDays.length === 0)
                }
                error={previewMonthError}
                showMonthNavigation={false}
                onSelectDay={(day) =>
                  openDateInCalendar(day.academicDate, day)
                }
                onViewCalendar={() => {
                  if (currentMonth && month !== currentMonth) {
                    if (previewMonthDays.length > 0) {
                      loadedCalendarMonthRef.current = currentMonth;
                      setCalendarDays(previewMonthDays);
                      setCalendarError(null);
                      setCalendarLoading(false);
                      const todayItem = previewMonthDays.find(
                        (d) => d.academicDate === effectiveTodayDate,
                      );
                      setSelectedDay(todayItem ?? previewMonthDays[0] ?? null);
                    } else {
                      setCalendarLoading(true);
                    }
                    setMonth(currentMonth);
                  }
                  setActiveTab("calendar");
                }}
                onRetry={() => {
                  if (!currentMonth) return;
                  setPreviewMonthLoading(true);
                  setPreviewMonthError(null);
                  void fetchCalendarMonth(currentMonth, currentMonth);
                }}
              />
            )}
          </div>
        )}

        {/* ==================== TAB 2: CALENDAR ==================== */}
        {activeTab === "calendar" && (
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <AttendanceCalendar
              mode="full"
              month={month}
              todayDate={effectiveTodayDate}
              todayKolkata={effectiveTodayDate}
              institutionTimezone={effectiveTimezone}
              days={calendarDays}
              selectedDate={selectedDay?.academicDate ?? null}
              loading={calendarLoading && calendarDays.length === 0}
              error={calendarError}
              showMonthNavigation={true}
              transitionDirection={calendarDirection}
              onShiftMonth={shiftMonth}
              onSelectDay={(day) => setSelectedDay(day)}
              onJumpToDate={(dateStr) => openDateInCalendar(dateStr)}
              onRetry={() => {
                if (!month) return;
                setCalendarLoading(true);
                setCalendarError(null);
                void fetchCalendarMonth(month, currentMonth || month);
              }}
            />
            <DailyAttendanceBreakdown
              key={selectedDay?.academicDate ?? month}
              selectedDay={selectedDay}
              todayDate={effectiveTodayDate}
              todayKolkata={effectiveTodayDate}
              corrections={portal?.corrections}
              loading={calendarLoading && !selectedDay}
              error={calendarError}
              onCorrectionSubmitted={() => {
                void syncPortalData({ force: true });
              }}
            />
          </div>
        )}

        {/* ==================== TAB 3: TIMETABLE ==================== */}
        {activeTab === "timetable" && portal && (
          <div className="space-y-3">
            {/* Horizontal MON | TUE | WED | THU | FRI Day Bar */}
            <div
              role="tablist"
              aria-label="Timetable weekdays"
              className="grid grid-cols-5 gap-1.5 rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8] p-1 dark:border-[#1F1F1F] dark:bg-[#111111]"
            >
              {TIMETABLE_DAYS.map((day) => {
                const active = activeWeekday === day.dow;
                return (
                  <button
                    key={day.dow}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedWeekday(day.dow);
                      setExpandedRuleIds({});
                    }}
                    className={`rounded-xl py-2 text-center text-xs font-bold tracking-wider transition ${
                      active
                        ? "bg-[#111111] text-white shadow-xs dark:bg-white dark:text-[#111111]"
                        : "text-[#52525B] hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
                    }`}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>

            {/* Compact Daily Schedule Header & Show Breaks Switch */}
            <div className="flex items-center justify-between gap-3 px-0.5 pt-0.5">
              <h2 className="text-sm font-bold tracking-tight">
                {TIMETABLE_DAYS.find((d) => d.dow === activeWeekday)?.full}
              </h2>

              <button
                type="button"
                role="switch"
                aria-checked={showBreaks}
                onClick={() => saveShowBreaksPreference(!showBreaks)}
                className="inline-flex shrink-0 items-center gap-2 text-xs font-medium text-[#52525B] transition hover:text-[#111111] dark:text-[#9CA3AF] dark:hover:text-white"
              >
                <span>Show breaks</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors motion-reduce:transition-none ${
                    showBreaks
                      ? "border-[#111111] bg-[#111111] dark:border-white dark:bg-white"
                      : "border-[#D1D5DB] bg-[#E5E7EB] dark:border-[#262626] dark:bg-[#1F1F1F]"
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-[#FFFFFF] transition-transform duration-150 motion-reduce:transition-none dark:bg-[#000000] ${
                      showBreaks ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            </div>

            <TimetableTimeline
              entries={selectedDayTimeline}
              activePeriodSeq={activeTimetableHourSeq}
              expandedRuleIds={expandedRuleIds}
              onToggleExpand={toggleRuleExpanded}
            />
          </div>
        )}

        {/* ==================== TAB 4: STATS ==================== */}
        {activeTab === "stats" && (
          <StudentStatsView
            portal={portal}
            loading={portalLoading}
            error={portalError}
            onRetry={() => {
              setPortalLoading(true);
              setPortalError(null);
              void syncPortalData({ force: true, checkAuth: !user });
            }}
          />
        )}

        {/* ==================== TAB 5: PROFILE ==================== */}
        {activeTab === "profile" &&
          (portal ? (
            <StudentProfileView
              portal={portal}
              onLogout={handleLogout}
              logoutBusy={logoutBusy}
              logoutError={logoutError}
            />
          ) : (
            <div className="mx-auto max-w-lg py-6">
              {portalLoading ? (
                <div className="animate-pulse space-y-4">
                  <div className="mx-auto h-21 w-21 rounded-[22px] bg-[#E5E7EB] dark:bg-[#1F1F1F]" />
                  <div className="mx-auto h-5 w-40 rounded bg-[#E5E7EB] dark:bg-[#1F1F1F]" />
                  <div className="h-32 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] dark:border-[#1F1F1F] dark:bg-[#111111]" />
                </div>
              ) : (
                <section className="rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/8 p-5 text-center text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
                  <p className="font-medium">
                    {portalError ?? "Unable to load profile information."}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPortalLoading(true);
                      setPortalError(null);
                      void syncPortalData({ force: true, checkAuth: !user });
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </section>
              )}
            </div>
          ))}
      </div>
    </AppShell>
  );
}
