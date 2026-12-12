// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { readJsonSafely } from "@/lib/http";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Layers,
  LayoutDashboard,
  MessageSquareWarning,
  RefreshCw,
  Search,
  Settings,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AppShell, type ShellNavItem } from "@/components/layout/AppShell";
import { StatusPill } from "@/components/ui/StatusPill";
import type { AcademicStatus } from "@/features/attendance/metrics";
import type { PublicUser } from "@/features/auth/types";
import { purgeForeignUserQueues } from "@/features/attendance/client/attendance-sync-queue";
import {
  type ClassOverviewPayload,
  DAY_NAMES,
  type PeriodFeedItem,
  type StudentHealthItem,
  downloadCsvFile,
  formatInstitutionDateTime,
  formatInstitutionTime,
  formatSlotBadge,
} from "@/features/academics/class-overview";

type SidebarTabId =
  | "dashboard"
  | "timetable"
  | "students"
  | "logs"
  | "corrections"
  | "exceptions"
  | "reports"
  | "settings";

function isVerifiedSessionStatus(status: string): boolean {
  return status === "finalized" || status === "recorded" || status === "locked";
}

export default function ClassTeacherHubPage() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUser | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [overview, setOverview] = useState<ClassOverviewPayload | null>(null);
  const [activeTab, setActiveTab] = useState<SidebarTabId>("dashboard");
  const [banner, setBanner] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // Quick Amend state (right-hand Bento panel)
  const [amendSessionId, setAmendSessionId] = useState("");
  const [amendStudentId, setAmendStudentId] = useState("");
  const [amendStatus, setAmendStatus] = useState<AcademicStatus>("present");
  const [amendReason, setAmendReason] = useState("");

  // Roster filters & modals
  const [studentQuery, setStudentQuery] = useState("");
  const [lowAttendanceOnly, setLowAttendanceOnly] = useState(false);
  const [newRollNo, setNewRollNo] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [csvText, setCsvText] = useState("");
  const [csvPreview, setCsvPreview] = useState<{
    rows: { rollNo: number; studentCode: string; displayName: string }[];
    errors: string[];
  } | null>(null);
  const [editingStudent, setEditingStudent] =
    useState<StudentHealthItem | null>(null);
  const [editRoll, setEditRoll] = useState("");
  const [editName, setEditName] = useState("");

  // Collapsible period hours on Today's Period Monitor
  const [collapsedPeriods, setCollapsedPeriods] = useState<
    Record<number, boolean>
  >({});

  // Logs filter
  const [logStatusFilter, setLogStatusFilter] = useState<
    "all" | "finalized" | "collecting"
  >("all");

  // Timetable recurring rule editor
  const [ruleDay, setRuleDay] = useState(1);
  const [ruleSeq, setRuleSeq] = useState(1);
  const [ruleSubject, setRuleSubject] = useState("");
  const [ruleTeacher, setRuleTeacher] = useState("");
  const [ruleStart, setRuleStart] = useState("09:30");
  const [ruleEnd, setRuleEnd] = useState("10:30");
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = useState("");

  // Single-day schedule exception form
  const [exDate, setExDate] = useState("");
  const [exType, setExType] = useState<
    "extra_session" | "swap" | "time_shift" | "cancellation" | "holiday"
  >("extra_session");
  const [exSeq, setExSeq] = useState(5);
  const [exSubject, setExSubject] = useState("");
  const [exTeacher, setExTeacher] = useState("");
  const [exStart, setExStart] = useState("15:30");
  const [exEnd, setExEnd] = useState("16:30");
  const [exReason, setExReason] = useState("");

  const fetchOverview = useCallback(async (classId: string, date?: string) => {
    const url = date
      ? `/api/v1/classes/${encodeURIComponent(classId)}/overview?date=${encodeURIComponent(date)}`
      : `/api/v1/classes/${encodeURIComponent(classId)}/overview`;
    const res = await fetch(url);
    if (!res.ok) return;
    const data = await readJsonSafely<ClassOverviewPayload>(res);
    if (data) setOverview(data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const authRes = await fetch("/api/v1/auth/me");
      if (!authRes.ok || cancelled) return;
      const authData = await readJsonSafely<{ user?: PublicUser | null }>(authRes);
      if (!authData?.user) {
        router.replace("/login");
        return;
      }
      if (!authData.user.isClassTeacher && authData.user.role !== "admin") {
        router.replace(authData.user.role === "student" ? "/student" : "/teach");
        return;
      }
      await purgeForeignUserQueues(
        authData.user.id,
        authData.user.institutionId
      );
      if (!cancelled) setUser(authData.user);

      let classId: string | null = authData.user.classId ?? null;
      if (!classId) {
        const tdRes = await fetch("/api/v1/teacher/dashboard");
        if (tdRes.ok && !cancelled) {
          const tdData = await readJsonSafely<{ classroom?: { id?: string } }>(
            tdRes
          );
          classId = tdData?.classroom?.id ?? null;
        }
      }
      if (!classId || cancelled) return;

      const url = selectedDate
        ? `/api/v1/classes/${encodeURIComponent(classId)}/overview?date=${encodeURIComponent(selectedDate)}`
        : `/api/v1/classes/${encodeURIComponent(classId)}/overview`;
      const ovRes = await fetch(url);
      if (cancelled) return;
      const ovData = await readJsonSafely<
        ClassOverviewPayload & { error?: string }
      >(ovRes);
      if (!ovRes.ok || !ovData) {
        setBanner({ kind: "error", text: ovData?.error ?? "Load failed" });
        return;
      }
      setOverview(ovData);
      const effectiveToday = ovData.todayDate ?? ovData.todayKolkata;
      if (!selectedDate) setSelectedDate(ovData.academicDate);
      if (!ruleEffectiveFrom) setRuleEffectiveFrom(effectiveToday);
      if (!exDate) setExDate(effectiveToday);
      if (!ruleSubject && ovData.subjects?.length) {
        setRuleSubject(ovData.subjects[0].id);
        setExSubject(ovData.subjects[0].id);
      }
      if (!ruleTeacher && ovData.teachers?.length) {
        setRuleTeacher(ovData.teachers[0].id);
        setExTeacher(ovData.teachers[0].id);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [router, selectedDate, ruleEffectiveFrom, exDate, ruleSubject, ruleTeacher]);

  const subjectById = useMemo(
    () => new Map((overview?.subjects ?? []).map((s) => [s.id, s])),
    [overview],
  );
  const teacherById = useMemo(
    () => new Map((overview?.teachers ?? []).map((t) => [t.id, t])),
    [overview],
  );
  const studentById = useMemo(
    () => new Map((overview?.studentHealth ?? []).map((s) => [s.id, s])),
    [overview],
  );

  // Derived KPI metrics & at-risk watchlist
  const { kpi, studentsBelow75, periodGroups } = useMemo(() => {
    const activeStudents = (overview?.studentHealth ?? []).filter(
      (s) => s.enrollmentStatus === "active",
    );
    const nonCancelledPeriods = (overview?.periodFeed ?? []).filter(
      (p) => !p.cancelled,
    );
    const finalizedToday = nonCancelledPeriods.filter((p) =>
      isVerifiedSessionStatus(p.sessionStatus),
    );
    const pendingPeriods = nonCancelledPeriods.filter(
      (p) => !isVerifiedSessionStatus(p.sessionStatus),
    );
    const lowAttendance = activeStudents
      .filter(
        (s) => s.summary.percentage !== null && s.summary.percentage < 75,
      )
      .slice()
      .sort(
        (a, b) =>
          (a.summary.percentage ?? 100) - (b.summary.percentage ?? 100),
      );
    const pendingCorrections = overview?.pendingCorrections.length ?? 0;

    let todayAttended = 0;
    let todayConducted = 0;
    for (const p of finalizedToday) {
      if (p.counts) {
        todayAttended += p.counts.attendedEquivalent;
        todayConducted += p.counts.eligibleConducted;
      }
    }
    const todayAttendanceRate =
      todayConducted > 0
        ? Math.round((todayAttended / todayConducted) * 1000) / 10
        : null;

    // Group scheduled slots into chronological period hours (P01..P05)
    const groupMap = new Map<number, PeriodFeedItem[]>();
    for (const p of overview?.periodFeed ?? []) {
      const list = groupMap.get(p.periodSeq) ?? [];
      list.push(p);
      groupMap.set(p.periodSeq, list);
    }
    const groups = Array.from(groupMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([periodSeq, items]) => {
        const activeItems = items.filter((i) => !i.cancelled);
        const doneCount = activeItems.filter((i) =>
          isVerifiedSessionStatus(i.sessionStatus),
        ).length;
        const first = items[0];
        const isParallel = items.length > 1;
        const slotType = formatSlotBadge(first.slotGroup);
        const title = isParallel
          ? `${slotType} Electives (${items.length} batches)`
          : `${first.subjectName}`;
        return {
          periodSeq,
          slotLabel: first.slotLabel,
          startLocalTime: first.startLocalTime,
          endLocalTime: first.endLocalTime,
          slotType,
          isParallel,
          title,
          items,
          activeCount: activeItems.length,
          doneCount,
          allFinalized: activeItems.length > 0 && doneCount === activeItems.length,
          allCancelled: activeItems.length === 0,
        };
      });

    const finalizedHours = groups.filter((g) => g.allFinalized).length;
    const activeHours = groups.filter((g) => !g.allCancelled).length;

    return {
      kpi: {
        totalStudents: activeStudents.length,
        inactiveStudents:
          (overview?.studentHealth.length ?? 0) - activeStudents.length,
        sessionsToday: nonCancelledPeriods.length,
        finalizedCount: finalizedToday.length,
        finalizedHours,
        totalHours: activeHours,
        pendingPeriodsList: pendingPeriods,
        pendingReviews: pendingPeriods.length + pendingCorrections,
        pendingCorrectionsCount: pendingCorrections,
        lowAttendanceCount: lowAttendance.length,
        todayAttendanceRate,
      },
      studentsBelow75: lowAttendance,
      periodGroups: groups,
    };
  }, [overview]);

  // Finalized sessions available for the right-hand Quick Amend card
  const finalizedSessions = useMemo(() => {
    const list = (overview?.recentSessions ?? []).filter(
      (s) => s.status === "finalized",
    );
    return list;
  }, [overview]);

  const selectedAmendSession = useMemo(() => {
    if (finalizedSessions.length === 0) return null;
    return (
      finalizedSessions.find((s) => s.id === amendSessionId) ??
      finalizedSessions[0]
    );
  }, [amendSessionId, finalizedSessions]);

  const eligibleAmendStudents = useMemo(() => {
    const all = (overview?.studentHealth ?? []).filter(
      (s) => s.enrollmentStatus === "active",
    );
    if (!selectedAmendSession) return all;
    return all.filter(
      (s) =>
        s.enrolledSubjectIds.length === 0 ||
        s.enrolledSubjectIds.includes(selectedAmendSession.subjectId),
    );
  }, [overview, selectedAmendSession]);

  const selectedAmendStudent = useMemo(() => {
    if (eligibleAmendStudents.length === 0) return null;
    return (
      eligibleAmendStudents.find((s) => s.id === amendStudentId) ??
      eligibleAmendStudents[0]
    );
  }, [amendStudentId, eligibleAmendStudents]);

  const filteredStudents = useMemo(() => {
    const list = overview?.studentHealth ?? [];
    const q = studentQuery.trim().toLowerCase();
    return list.filter((s) => {
      if (
        lowAttendanceOnly &&
        (s.summary.percentage === null || s.summary.percentage >= 75)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.displayName.toLowerCase().includes(q) ||
        String(s.rollNo).includes(q) ||
        s.studentCode.toLowerCase().includes(q)
      );
    });
  }, [overview, studentQuery, lowAttendanceOnly]);

  const nextWeekdayDate = useMemo(() => {
    const base = overview?.academicDate || selectedDate || "2026-12-07";
    const [y, m, d] = base.split("-").map(Number);
    if (!y || !m || !d) return "2026-12-07";
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    do {
      dt.setUTCDate(dt.getUTCDate() + 1);
    } while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6);
    return dt.toISOString().slice(0, 10);
  }, [overview, selectedDate]);

  const filteredLogs = useMemo(() => {
    const list = overview?.recentSessions ?? [];
    if (logStatusFilter === "all") return list;
    return list.filter((s) => s.status === logStatusFilter);
  }, [overview, logStatusFilter]);

  const handleOpenPeriodSession = async (p: PeriodFeedItem) => {
    if (p.sessionId) {
      router.push(`/teach/session/${p.sessionId}`);
      return;
    }
    if (!overview) return;
    setBusy(true);
    try {
      const res = await fetch("/api/v1/periods/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          academicDate: overview.academicDate,
          periodSeq: p.periodSeq,
          subjectId: p.subjectId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Could not open hour";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      router.push(`/teach/session/${data.session.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview || !selectedAmendSession || !selectedAmendStudent) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/sessions/${encodeURIComponent(selectedAmendSession.id)}/amendments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentId: selectedAmendStudent.id,
            newStatus: amendStatus,
            reason: amendReason.trim(),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Amendment failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      const msg = `Amended Roll #${String(selectedAmendStudent.rollNo).padStart(2, "0")} (${selectedAmendStudent.displayName}) to ${amendStatus.toUpperCase()}.`;
      setAmendReason("");
      await fetchOverview(overview.classroom.id, selectedDate);
      setBanner({ kind: "success", text: msg });
      toast.success(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/students`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rollNo: Number(newRollNo),
            studentCode: newCode,
            displayName: newName,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Add student failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      setNewName("");
      setNewRollNo("");
      setNewCode("");
      await fetchOverview(overview.classroom.id, selectedDate);
      toast.success("Student enrolled into class roster.");
      setBanner({ kind: "success", text: "Student enrolled into class roster." });
    } finally {
      setBusy(false);
    }
  };

  const handleCsvAction = async (previewOnly: boolean) => {
    if (!overview || !csvText.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/students`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csvText, previewOnly }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "CSV import failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      if (previewOnly) {
        setCsvPreview(data);
      } else {
        setCsvText("");
        setCsvPreview(null);
        await fetchOverview(overview.classroom.id, selectedDate);
        const msg = `Imported ${data.students.length} student(s).`;
        toast.success(msg);
        setBanner({ kind: "success", text: msg });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStudentEdit = async () => {
    if (!overview || !editingStudent) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/students/${encodeURIComponent(editingStudent.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rollNo: Number(editRoll),
            displayName: editName,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Update failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      setEditingStudent(null);
      await fetchOverview(overview.classroom.id, selectedDate);
      toast.success("Student updated (historical snapshots preserved).");
      setBanner({
        kind: "success",
        text: "Student updated (historical snapshots preserved).",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStudentActive = async (stu: StudentHealthItem) => {
    if (!overview) return;
    setBusy(true);
    try {
      const nextStatus =
        stu.enrollmentStatus === "active" ? "inactive" : "active";
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/students/${encodeURIComponent(stu.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enrollmentStatus: nextStatus }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Status change failed");
        return;
      }
      await fetchOverview(overview.classroom.id, selectedDate);
      toast.success(`${stu.displayName} marked ${nextStatus}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecurringRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/timetable/rules`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            effectiveFrom: ruleEffectiveFrom,
            rules: [
              {
                dayOfWeek: ruleDay,
                periodSeq: ruleSeq,
                subjectId: ruleSubject,
                teacherUserId: ruleTeacher,
                startLocalTime: ruleStart,
                endLocalTime: ruleEnd,
              },
            ],
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Timetable update failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      await fetchOverview(overview.classroom.id, selectedDate);
      const msg = `Updated ${DAY_NAMES[ruleDay]} Hour ${ruleSeq} effective from ${ruleEffectiveFrom}.`;
      toast.success(msg);
      setBanner({ kind: "success", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(overview.classroom.id)}/schedule/exceptions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            academicDate: exDate,
            type: exType,
            targetPeriodSeq: exType === "holiday" ? null : exSeq,
            reason: exReason,
            payload: {
              periodSeq: exSeq,
              ...(exType === "extra_session" || exType === "swap"
                ? { subjectId: exSubject, teacherUserId: exTeacher }
                : {}),
              ...(exType === "extra_session" || exType === "time_shift"
                ? { startLocalTime: exStart, endLocalTime: exEnd }
                : {}),
            },
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Exception failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      setExReason("");
      await fetchOverview(overview.classroom.id, selectedDate);
      const msg = `Schedule exception (${exType}) saved for ${exDate}.`;
      toast.success(msg);
      setBanner({ kind: "success", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveCorrection = async (
    correctionId: string,
    decision: "approved" | "rejected",
    newStatus?: "present" | "excused",
  ) => {
    if (!overview) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/v1/corrections/${encodeURIComponent(correctionId)}/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(newStatus ? { newStatus } : {}),
            resolutionNote:
              decision === "approved"
                ? `Approved by Class teacher (${newStatus ?? "unchanged"})`
                : "Rejected by Class teacher",
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error ?? "Resolution failed";
        setBanner({ kind: "error", text: msg });
        toast.error(msg);
        return;
      }
      await fetchOverview(overview.classroom.id, selectedDate);
      const msg = `Correction request ${decision}.`;
      toast.success(msg);
      setBanner({ kind: "success", text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleExportRosterCsv = () => {
    if (!overview) return;
    const exportDate = overview.todayDate ?? overview.todayKolkata;
    downloadCsvFile(
      `${overview.classroom.code}-roster-health-${exportDate}.csv`,
      ["Roll No", "Candidate Code", "Name", "Status", "Attended", "Marked", "Rate %"],
      overview.studentHealth.map((s) => [
        s.rollNo,
        s.studentCode,
        s.displayName,
        s.enrollmentStatus.toUpperCase(),
        s.summary.attendedEquivalent,
        s.summary.eligibleConducted,
        s.summary.percentage === null ? "N/A" : `${s.summary.percentage}%`,
      ]),
    );
    toast.success("Downloaded roster attendance CSV.");
  };

  const handleExportLogsCsv = () => {
    if (!overview) return;
    const exportDate = overview.todayDate ?? overview.todayKolkata;
    downloadCsvFile(
      `${overview.classroom.code}-sessions-${exportDate}.csv`,
      ["Date", "Hour", "Subject Code", "Subject Name", "Faculty", "Status", "Present", "Absent", "Late", "Excused"],
      (overview.recentSessions ?? []).map((s) => [
        s.academicDate,
        `H${s.periodSeq}`,
        s.subjectCode,
        s.subjectName,
        s.teacherName,
        s.status.toUpperCase(),
        s.counts.presentCount,
        s.counts.absentCount,
        s.counts.lateCount,
        s.counts.excusedCount,
      ]),
    );
    toast.success("Downloaded session logs CSV.");
  };

  const handleExportRevisionsCsv = () => {
    if (!overview) return;
    const exportDate = overview.todayDate ?? overview.todayKolkata;
    downloadCsvFile(
      `${overview.classroom.code}-audit-revisions-${exportDate}.csv`,
      ["Timestamp (UTC)", "Date", "Hour", "Subject", "Student", "From", "To", "Actor", "Reason"],
      overview.recentRevisions.map((r) => {
        const stu = studentById.get(r.studentId);
        const sub = subjectById.get(r.subjectId);
        return [
          r.createdAtIso,
          r.academicDate,
          `H${r.periodSeq}`,
          sub?.code ?? r.subjectId,
          stu ? `#${stu.rollNo} ${stu.displayName}` : r.studentId,
          r.previousStatus,
          r.newStatus,
          r.actorName,
          r.reason,
        ];
      }),
    );
    toast.success("Downloaded audit revisions CSV.");
  };

  const sidebarItems: ShellNavItem[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "timetable", label: "Timetable", icon: Layers },
    { id: "students", label: "Students", icon: Users },
    { id: "logs", label: "Attendance Logs", icon: ClipboardList },
    {
      id: "corrections",
      label: "Corrections",
      icon: MessageSquareWarning,
      badge: overview?.pendingCorrections.length ?? 0,
    },
    { id: "exceptions", label: "Calendar Exceptions", icon: CalendarOff },
    { id: "reports", label: "Reports", icon: BarChart3 },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  const renderSessionStatusPill = (status: string, cancelled: boolean) => {
    if (cancelled || status === "cancelled") {
      return <StatusPill variant="absent" label="CANCELLED" />;
    }
    if (status === "locked") return <StatusPill variant="locked" />;
    if (status === "recorded" || status === "finalized") {
      return <StatusPill variant="recorded" />;
    }
    if (status === "in_progress" || status === "collecting") {
      return <StatusPill variant="in_progress" />;
    }
    if (status === "not_taken") return <StatusPill variant="not_taken" />;
    return <StatusPill variant="pending" />;
  };

  return (
    <AppShell
      user={user}
      variant="sidebar"
      classBadge={overview?.classroom.name}
      institutionLabel={overview?.institutionShortName ?? overview?.institutionName}
      sidebarItems={sidebarItems}
      activeSidebarId={activeTab}
      onSelectSidebarId={(id) => setActiveTab(id as SidebarTabId)}
      pendingAlertCount={overview?.pendingCorrections.length ?? 0}
      onAlertClick={() => setActiveTab("corrections")}
    >
      <div className="space-y-5">
        {/* Top Page Title & Date Bar */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Class Teacher Hub</h1>
            <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
              Overview, sessions, timetable, roster and audit
              {overview?.classroom.name ? ` for ${overview.classroom.name}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-2 text-xs font-medium dark:border-[#1F1F1F] dark:bg-[#111111]">
              <Calendar className="h-3.5 w-3.5 text-[#52525B]" />
              <input
                type="date"
                aria-label="Academic date"
                value={selectedDate || overview?.academicDate || ""}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() =>
                overview && void fetchOverview(overview.classroom.id, selectedDate)
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-2 text-xs font-semibold text-[#111111] transition hover:bg-[#E5E7EB]/60 dark:border-[#1F1F1F] dark:bg-[#111111] dark:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync
            </button>
          </div>
        </div>

        {banner && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-medium ${
              banner.kind === "error"
                ? "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#F87171]"
                : "border-[#16A34A]/35 bg-[#16A34A]/12 text-[#166534] dark:text-[#4ADE80]"
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* ==================== 1. DASHBOARD VIEW ==================== */}
        {activeTab === "dashboard" && (
          <div className="space-y-5">
            {/* 4 Actionable KPIs */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-[#3B82F6]/25 bg-[#3B82F6]/10 p-4 dark:border-[#3B82F6]/30 dark:bg-[#3B82F6]/15">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#1E40AF] dark:text-[#93C5FD]">
                    Hours Submitted Today
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF]/85 text-[#2563EB] dark:bg-[#111111]">
                    <Calendar className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-display text-2xl font-bold tracking-tight text-[#1E40AF] dark:text-[#60A5FA]">
                    {kpi.finalizedHours}/{kpi.totalHours}
                  </div>
                  <span className="text-[11px] font-medium text-[#1E40AF] dark:text-[#93C5FD]">
                    {kpi.finalizedCount}/{kpi.sessionsToday} batches
                  </span>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-[#16A34A]/25 bg-[#16A34A]/12 p-4 dark:border-[#16A34A]/30 dark:bg-[#16A34A]/15">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#166534] dark:text-[#86EFAC]">
                    Today&apos;s Attendance
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF]/85 text-[#166534] dark:bg-[#111111]">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-display text-2xl font-bold tracking-tight text-[#166534] dark:text-[#4ADE80]">
                    {kpi.todayAttendanceRate !== null
                      ? `${kpi.todayAttendanceRate}%`
                      : "—"}
                  </div>
                  <span className="text-[11px] font-medium text-[#166534] dark:text-[#86EFAC]">
                    {overview?.todayAbsentees?.length ?? 0} absent today
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setLowAttendanceOnly(true);
                  setActiveTab("students");
                }}
                className="flex flex-col justify-between gap-2.5 rounded-2xl border border-[#EF4444]/25 bg-[#EF4444]/10 p-4 text-left transition hover:border-[#EF4444]/50 dark:border-[#EF4444]/30 dark:bg-[#EF4444]/15"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
                    Students Below 75%
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF]/85 text-[#DC2626] dark:bg-[#111111]">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-display text-2xl font-bold tracking-tight text-[#991B1B] dark:text-[#F87171]">
                    {kpi.lowAttendanceCount}
                  </div>
                  <span className="text-[11px] font-medium text-[#991B1B] dark:text-[#FCA5A5]">
                    {kpi.totalStudents} enrolled
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("corrections")}
                className="flex flex-col justify-between gap-2.5 rounded-2xl border border-[#F59E0B]/25 bg-[#F59E0B]/12 p-4 text-left transition hover:border-[#F59E0B]/50 dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/15"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#92400E] dark:text-[#FCD34D]">
                    Correction Requests
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF]/85 text-[#D97706] dark:bg-[#111111]">
                    <Clock className="h-4 w-4" />
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="font-display text-2xl font-bold tracking-tight text-[#92400E] dark:text-[#FBBF24]">
                    {kpi.pendingCorrectionsCount}
                  </div>
                  <span className="text-[11px] font-medium text-[#92400E] dark:text-[#FCD34D]">
                    {kpi.pendingCorrectionsCount > 0 ? "Needs review" : "All caught up"}
                  </span>
                </div>
              </button>
            </section>

            {/* Main Focus (~70%) + Needs Attention Side Panel (~30%) */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Today's Period Monitor (P01 - P05) */}
              <section className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs xl:col-span-8 dark:border-[#1F1F1F] dark:bg-[#111111]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold tracking-tight">
                      Today&apos;s Hour Monitor
                    </h2>
                    <p className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                      {overview?.classroom.code ? `${overview.classroom.code} • ` : ""}
                      {overview?.academicDate ?? "Loading..."} • Cross-teacher roll-call tracker
                    </p>
                  </div>

                  <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full bg-[#16A34A]/12 px-2.5 py-1 text-[10px] font-semibold text-[#166534] dark:text-[#4ADE80]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                    Live Sync
                  </span>
                </div>

                {overview?.isHoliday ? (
                  <div className="rounded-xl border border-[#3B82F6]/25 bg-[#3B82F6]/10 p-6 text-center text-xs text-[#1D4ED8] dark:text-[#60A5FA]">
                    Confirmed Holiday: {overview.holidayReason ?? "No classes scheduled"}
                  </div>
                ) : !overview || periodGroups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#E5E7EB] bg-[#F5F6F8]/50 p-8 text-center text-xs text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F]/30 dark:text-[#9CA3AF]">
                    <p>
                      No regular sessions scheduled for {overview?.academicDate ?? "this date"}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedDate(nextWeekdayDate)}
                      className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-[11px] font-semibold text-white transition hover:bg-black/85 dark:bg-white dark:text-[#111111]"
                    >
                      Preview Next Working Day ({nextWeekdayDate})
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {periodGroups.map((group) => {
                      const collapsed = Boolean(collapsedPeriods[group.periodSeq]);
                      const single = !group.isParallel ? group.items[0] : null;

                      if (single) {
                        const isFinalized = isVerifiedSessionStatus(
                          single.sessionStatus,
                        );
                        return (
                          <div
                            key={`hour-${group.periodSeq}`}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8]/55 p-4 transition hover:border-[#111111]/25 dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/40"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3.5">
                              <div className="flex w-20 shrink-0 flex-col">
                                <span className="font-mono text-xs font-bold">
                                  H{String(group.periodSeq).padStart(2, "0")}
                                </span>
                                <span className="text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                                  {group.startLocalTime}–{group.endLocalTime}
                                </span>
                              </div>

                              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#3B82F6]/12 px-2.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                                {group.slotType}
                              </span>

                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-bold">
                                  {single.subjectName}
                                </div>
                                <div className="truncate text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                                  {single.subjectCode} •{" "}
                                  {single.markedByTeacherName ?? single.scheduledTeacherName} •{" "}
                                  {single.enrolledCount} enrolled
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-3">
                              {single.counts && (
                                <div className="hidden text-right text-[11px] sm:block">
                                  <div className="font-semibold">
                                    ✓ {single.counts.presentCount} / × {single.counts.absentCount}
                                  </div>
                                  <div className="text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                                    {single.finalizedAtIso
                                      ? `Synced ${formatInstitutionTime(single.finalizedAtIso, overview?.institutionTimezone)}`
                                      : "In progress"}
                                  </div>
                                </div>
                              )}
                              {renderSessionStatusPill(single.sessionStatus, single.cancelled)}
                              {!single.cancelled && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleOpenPeriodSession(single)}
                                  className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-semibold transition ${
                                    isFinalized
                                      ? "border border-[#E5E7EB] bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F6F8] dark:border-[#262626] dark:bg-[#111111] dark:text-white"
                                      : "bg-[#111111] text-white hover:bg-black/85 dark:bg-white dark:text-[#111111]"
                                  }`}
                                >
                                  {isFinalized ? "Amend" : "Open"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={`hour-${group.periodSeq}`}
                          className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] dark:border-[#1F1F1F] dark:bg-[#111111]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedPeriods((prev) => ({
                                ...prev,
                                [group.periodSeq]: !prev[group.periodSeq],
                              }))
                            }
                            className="flex w-full items-center justify-between gap-3 bg-[#F5F6F8]/80 px-4 py-3 text-left transition hover:bg-[#F5F6F8] dark:bg-[#1F1F1F]/60 dark:hover:bg-[#1F1F1F]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <div className="flex w-20 shrink-0 flex-col">
                                <span className="font-mono text-xs font-bold">
                                  H{String(group.periodSeq).padStart(2, "0")}
                                </span>
                                <span className="text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                                  {group.startLocalTime}–{group.endLocalTime}
                                </span>
                              </div>
                              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#3B82F6]/12 px-2.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                                {group.slotType}
                              </span>
                              <span className="truncate text-xs font-bold">
                                {group.title}
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <span
                                className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                  group.allFinalized
                                    ? "bg-[#16A34A]/15 text-[#166534] dark:text-[#4ADE80]"
                                    : "bg-[#F59E0B]/15 text-[#92400E] dark:text-[#FBBF24]"
                                }`}
                              >
                                {group.doneCount}/{group.activeCount} Finalized
                              </span>
                              {collapsed ? (
                                <ChevronRight className="h-4 w-4 text-[#52525B]" />
                              ) : (
                                <ChevronDown className="h-4 w-4 text-[#52525B]" />
                              )}
                            </div>
                          </button>

                          {!collapsed && (
                            <div className="divide-y divide-[#E5E7EB]/70 border-t border-[#E5E7EB]/80 dark:divide-[#1F1F1F] dark:border-[#1F1F1F]">
                              {group.items.map((item) => {
                                const isFinalized = isVerifiedSessionStatus(
                                  item.sessionStatus,
                                );
                                return (
                                  <div
                                    key={`${item.periodSeq}:${item.subjectId}`}
                                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition hover:bg-[#F5F6F8]/60 dark:hover:bg-[#1F1F1F]/40"
                                  >
                                    <div className="min-w-0 flex-1 pl-2 sm:pl-6">
                                      <div className="truncate font-semibold">
                                        {item.subjectName}
                                      </div>
                                      <div className="truncate text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                                        {item.subjectCode} •{" "}
                                        {item.markedByTeacherName ?? item.scheduledTeacherName} •{" "}
                                        {item.enrolledCount} enrolled
                                      </div>
                                    </div>

                                    <div className="flex shrink-0 items-center gap-2.5">
                                      {item.counts && (
                                        <span className="hidden text-[11px] font-semibold text-[#52525B] sm:inline dark:text-[#9CA3AF]">
                                          {item.counts.presentCount}P / {item.counts.absentCount}A
                                        </span>
                                      )}
                                      {renderSessionStatusPill(item.sessionStatus, item.cancelled)}
                                      {!item.cancelled && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleOpenPeriodSession(item)}
                                          className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                                            isFinalized
                                              ? "border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] hover:bg-[#E5E7EB]/60 dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-white"
                                              : "bg-[#111111] text-white hover:bg-black/85 dark:bg-white dark:text-[#111111]"
                                          }`}
                                        >
                                          {isFinalized ? "Amend" : "Open"}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Needs Attention Today Side Panel (~30%) */}
              <div className="space-y-5 xl:col-span-4">
                {/* 1. Missing Roll Calls / Pending Faculty */}
                <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold tracking-tight">
                      Pending Roll Calls
                    </h2>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F59E0B]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:text-[#FBBF24]">
                      {kpi.pendingPeriodsList.length} pending
                    </span>
                  </div>

                  {kpi.sessionsToday === 0 ? (
                    <div className="rounded-xl bg-[#F5F6F8] px-3.5 py-3 text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
                      No scheduled classes on {overview?.academicDate}.
                    </div>
                  ) : kpi.pendingPeriodsList.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl bg-[#16A34A]/12 px-3.5 py-3 text-xs font-semibold text-[#166534] dark:text-[#4ADE80]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      All scheduled roll calls finalized today!
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {kpi.pendingPeriodsList.slice(0, 5).map((p) => (
                        <button
                          key={`missing-${p.periodSeq}:${p.subjectId}`}
                          type="button"
                          onClick={() => void handleOpenPeriodSession(p)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 px-3 py-2 text-left text-xs transition hover:border-[#111111]/30 dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/60"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold">
                              H{String(p.periodSeq).padStart(2, "0")} • {p.subjectCode}
                            </div>
                            <div className="truncate text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                              {p.scheduledTeacherName}
                            </div>
                          </div>
                          <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">
                            Open →
                          </span>
                        </button>
                      ))}
                      {kpi.pendingPeriodsList.length > 5 && (
                        <div className="text-center text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                          + {kpi.pendingPeriodsList.length - 5} more in Hour Monitor
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 2. Today's Absentees */}
                <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold tracking-tight">
                      Today&apos;s Absentees
                    </h2>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[#EF4444]/12 px-2.5 py-0.5 text-[10px] font-semibold text-[#B91C1C] dark:text-[#F87171]">
                      {overview?.todayAbsentees?.length ?? 0} students
                    </span>
                  </div>

                  {kpi.finalizedCount === 0 ? (
                    <div className="rounded-xl bg-[#F5F6F8] px-3.5 py-3 text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
                      Absentees appear here once any session is finalized on {overview?.academicDate}.
                    </div>
                  ) : !overview?.todayAbsentees || overview.todayAbsentees.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl bg-[#16A34A]/12 px-3.5 py-3 text-xs font-semibold text-[#166534] dark:text-[#4ADE80]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      100% attendance across finalized sessions today.
                    </div>
                  ) : (
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {overview.todayAbsentees.map((ab) => (
                        <div
                          key={ab.studentId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/60 px-3 py-2 text-xs dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/60"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold">
                              #{String(ab.rollNo).padStart(2, "0")} {ab.displayName}
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              {ab.missedPeriods.map((mp) => (
                                <button
                                  key={mp.sessionId}
                                  type="button"
                                  onClick={() =>
                                    router.push(`/teach/session/${mp.sessionId}`)
                                  }
                                  className="rounded-md bg-[#EF4444]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C] hover:underline dark:text-[#F87171]"
                                >
                                  H{String(mp.periodSeq).padStart(2, "0")} {mp.subjectCode}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 3. Pending Correction Requests */}
                <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold tracking-tight">
                      Correction Requests
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab("corrections")}
                      className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
                    >
                      View All →
                    </button>
                  </div>

                  {!overview || overview.pendingCorrections.length === 0 ? (
                    <div className="rounded-xl bg-[#F5F6F8] px-3.5 py-3 text-xs text-[#52525B] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
                      0 pending student correction requests.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {overview.pendingCorrections.slice(0, 3).map((c) => (
                        <div
                          key={c.id}
                          className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-3 text-xs dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/60"
                        >
                          <div>
                            <div className="truncate font-semibold">
                              #{String(c.rollNo).padStart(2, "0")} {c.studentName}
                            </div>
                            <div className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                              {c.academicDate} H{c.periodSeq} •{" "}
                              {subjectById.get(c.subjectId)?.code ?? c.subjectId}
                            </div>
                            <div className="mt-1 truncate text-[11px]">
                              {c.reason}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleResolveCorrection(c.id, "approved", "present")
                              }
                              className="rounded-full bg-[#15803D] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#166534]"
                            >
                              Present
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleResolveCorrection(c.id, "approved", "excused")
                              }
                              className="rounded-full bg-[#2563EB] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#1D4ED8]"
                            >
                              Excused
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleResolveCorrection(c.id, "rejected")
                              }
                              className="rounded-full border border-[#EF4444]/40 px-2.5 py-1 text-[10px] font-semibold text-[#B91C1C] dark:text-[#F87171]"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 4. Below 75% Watchlist */}
                <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold tracking-tight">
                      Below 75% Watchlist
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setLowAttendanceOnly(true);
                        setActiveTab("students");
                      }}
                      className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#1D4ED8] hover:underline dark:text-[#60A5FA]"
                    >
                      Manage →
                    </button>
                  </div>

                  {studentsBelow75.length === 0 ? (
                    <div className="flex items-center gap-2 rounded-xl bg-[#16A34A]/12 px-3.5 py-3 text-xs font-semibold text-[#166534] dark:text-[#4ADE80]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      All active students are ≥ 75% attendance.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {studentsBelow75.slice(0, 5).map((stu) => (
                        <div
                          key={stu.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/60 px-3 py-2 text-xs dark:border-[#1F1F1F] dark:bg-[#1F1F1F]/60"
                        >
                          <span className="truncate font-semibold">
                            #{String(stu.rollNo).padStart(2, "0")} {stu.displayName}
                          </span>
                          <span className="shrink-0 rounded-full bg-[#EF4444]/15 px-2 py-0.5 text-[11px] font-bold text-[#B91C1C] dark:text-[#F87171]">
                            {stu.summary.displayPercentage}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 3. TIMETABLE VIEW ==================== */}
        {activeTab === "timetable" && (
          <div className="grid gap-5 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleSaveRecurringRule(e)}
              className="space-y-3.5 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]"
            >
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <Layers className="h-4 w-4 text-[#3B82F6]" />
                  Update Recurring Weekly Slot
                </h2>
                <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Going-forward timetable versioning — past finalized dates remain immutable.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Day</label>
                  <select
                    value={ruleDay}
                    onChange={(e) => setRuleDay(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  >
                    {[1, 2, 3, 4, 5, 6].map((d) => (
                      <option key={d} value={d}>
                        {DAY_NAMES[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Hour #</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={ruleSeq}
                    onChange={(e) => setRuleSeq(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Subject</label>
                  <select
                    value={ruleSubject}
                    onChange={(e) => setRuleSubject(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  >
                    {overview?.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} • {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Assigned Faculty</label>
                  <select
                    value={ruleTeacher}
                    onChange={(e) => setRuleTeacher(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  >
                    {overview?.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.displayName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Start</label>
                  <input
                    type="time"
                    value={ruleStart}
                    onChange={(e) => setRuleStart(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">End</label>
                  <input
                    type="time"
                    value={ruleEnd}
                    onChange={(e) => setRuleEnd(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Effective From</label>
                  <input
                    type="date"
                    value={ruleEffectiveFrom}
                    onChange={(e) => setRuleEffectiveFrom(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-black/85 disabled:opacity-50 dark:bg-white dark:text-[#111111]"
              >
                Save Timetable Slot Version
              </button>
            </form>

            <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
              <h2 className="mb-3 text-sm font-bold">
                Active Weekly Rules ({overview?.timetableRules.length ?? 0} slots)
              </h2>
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1 text-xs">
                {overview?.timetableRules.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]/70"
                  >
                    <div>
                      <span className="font-mono font-bold">
                        {DAY_NAMES[r.dayOfWeek]} H{r.periodSeq}
                      </span>{" "}
                      • {subjectById.get(r.subjectId)?.code ?? r.subjectId}{" "}
                      <span className="text-[#52525B] dark:text-[#9CA3AF]">
                        ({subjectById.get(r.subjectId)?.name})
                      </span>
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                      {r.startLocalTime}–{r.endLocalTime} •{" "}
                      {teacherById.get(r.teacherUserId)?.displayName}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* ==================== 4. STUDENTS & ROSTER VIEW ==================== */}
        {activeTab === "students" && (
          <div className="space-y-5">
            <div className="grid gap-4 lg:grid-cols-2">
              <form
                onSubmit={(e) => void handleAddStudent(e)}
                className="space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]"
              >
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <UserPlus className="h-4 w-4 text-[#16A34A]" />
                  Add Single Student
                </h2>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <input
                    type="number"
                    min={1}
                    required
                    value={newRollNo}
                    onChange={(e) => setNewRollNo(e.target.value)}
                    placeholder="Roll"
                    className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Candidate Code"
                    className="col-span-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Full student name"
                    className="flex-1 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 text-xs dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-[#111111]"
                  >
                    Enroll
                  </button>
                </div>
              </form>

              <div className="space-y-2.5 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <FileSpreadsheet className="h-4 w-4 text-[#3B82F6]" />
                  Bulk CSV Roster Import (Preview + Commit)
                </h2>
                <textarea
                  rows={2}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={"roll_no,student_code,display_name\n25,DEM-2026-025,Aarav Sharma"}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-2.5 font-mono text-xs dark:border-[#262626] dark:bg-[#1F1F1F]"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || !csvText.trim()}
                    onClick={() => void handleCsvAction(true)}
                    className="rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  >
                    Preview CSV
                  </button>
                  <button
                    type="button"
                    disabled={busy || !csvText.trim()}
                    onClick={() => void handleCsvAction(false)}
                    className="rounded-full bg-[#15803D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                  >
                    Commit Import
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRosterCsv}
                    className="inline-flex items-center gap-1 rounded-full bg-[#111111] px-3.5 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Roster
                  </button>
                </div>
                {csvPreview && (
                  <div className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                    Parsed {csvPreview.rows.length} valid row(s);{" "}
                    {csvPreview.errors.length} error(s).{" "}
                    {csvPreview.errors.join(" | ")}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative w-full sm:w-80">
                <Search className="absolute top-2.5 left-3.5 h-3.5 w-3.5 text-[#52525B]" />
                <input
                  type="search"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Search by roll, name or candidate code..."
                  className="w-full rounded-full border border-[#E5E7EB] bg-[#F5F6F8] py-2 pr-3.5 pl-9 text-xs dark:border-[#262626] dark:bg-[#111111]"
                />
              </div>

              <button
                type="button"
                onClick={() => setLowAttendanceOnly((v) => !v)}
                className={`rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                  lowAttendanceOnly
                    ? "bg-[#DC2626] text-white"
                    : "border border-[#E5E7EB] bg-[#F5F6F8] text-[#111111] dark:border-[#262626] dark:bg-[#111111] dark:text-white"
                }`}
              >
                Below 75% Threshold Only ({kpi.lowAttendanceCount})
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E7EB] bg-[#F5F6F8] text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:border-[#1F1F1F] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]">
                  <tr>
                    <th className="px-4 py-3">Roll</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Attended</th>
                    <th className="px-4 py-3">Rate</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]/70 dark:divide-[#1F1F1F]">
                  {filteredStudents.map((stu) => {
                    const pct = stu.summary.percentage;
                    const below = pct !== null && pct < 75;
                    return (
                      <tr
                        key={stu.id}
                        className={
                          stu.enrollmentStatus === "inactive" ? "opacity-50" : ""
                        }
                      >
                        <td className="px-4 py-3 font-mono font-bold">
                          {String(stu.rollNo).padStart(2, "0")}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold">{stu.displayName}</div>
                          <div className="font-mono text-[10px] text-[#52525B] dark:text-[#9CA3AF]">
                            {stu.studentCode}
                            {stu.enrollmentStatus === "inactive" ? " • INACTIVE" : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#52525B] dark:text-[#9CA3AF]">
                          {stu.summary.attendedEquivalent}/{stu.summary.eligibleConducted}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              pct === null
                                ? "bg-[#F5F6F8] text-[#52525B] dark:bg-[#1F1F1F]"
                                : below
                                  ? "bg-[#EF4444]/15 text-[#B91C1C] dark:text-[#F87171]"
                                  : "bg-[#16A34A]/15 text-[#166534] dark:text-[#4ADE80]"
                            }`}
                          >
                            {pct === null ? "N/A" : `${pct}%`}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudent(stu);
                                setEditRoll(String(stu.rollNo));
                                setEditName(stu.displayName);
                              }}
                              className="rounded-full border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F5F6F8] dark:border-[#262626] dark:hover:bg-[#1F1F1F]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStudentActive(stu)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-semibold hover:bg-[#F5F6F8] dark:border-[#262626] dark:hover:bg-[#1F1F1F]"
                            >
                              <UserMinus className="h-3 w-3" />
                              {stu.enrollmentStatus === "active"
                                ? "Deactivate"
                                : "Reactivate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== 5. ATTENDANCE LOGS & AMEND VIEW ==================== */}
        {activeTab === "logs" && (
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-8">
              <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold">
                      Cross-Teacher Session Logs ({filteredLogs.length})
                    </h2>
                    <p className="text-xs text-[#52525B] dark:text-[#9CA3AF]">
                      Tap any session to inspect individual student records or amend with reason.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(["all", "finalized", "collecting"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setLogStatusFilter(st)}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition ${
                          logStatusFilter === st
                            ? "bg-[#111111] text-white dark:bg-white dark:text-[#111111]"
                            : "border border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F]"
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredLogs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#E5E7EB] p-6 text-center text-xs text-[#52525B] dark:border-[#262626]">
                    No sessions match this filter yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E7EB] text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:border-[#1F1F1F] dark:text-[#9CA3AF]">
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Hour</th>
                          <th className="py-2 pr-3">Subject</th>
                          <th className="py-2 pr-3">Faculty</th>
                          <th className="py-2 pr-3">Counts</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]/70 dark:divide-[#1F1F1F]">
                        {filteredLogs.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 pr-3 font-mono">{s.academicDate}</td>
                            <td className="py-2.5 pr-3 font-mono font-bold">
                              H{String(s.periodSeq).padStart(2, "0")}
                            </td>
                            <td className="py-2.5 pr-3 font-semibold">
                              {s.subjectCode} • {s.subjectName}
                            </td>
                            <td className="py-2.5 pr-3 text-[#52525B] dark:text-[#9CA3AF]">
                              {s.teacherName}
                            </td>
                            <td className="py-2.5 pr-3">
                              ✓ {s.counts.presentCount} / × {s.counts.absentCount}
                            </td>
                            <td className="py-2.5 pr-3">
                              {renderSessionStatusPill(
                                s.lifecycle ?? s.status,
                                s.status === "cancelled",
                              )}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => router.push(`/teach/session/${s.id}`)}
                                className="rounded-full bg-[#111111] px-3 py-1 text-[11px] font-semibold text-white dark:bg-white dark:text-[#111111]"
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
                  <History className="h-4 w-4 text-[#3B82F6]" />
                  Immutable Revision &amp; Audit Events ({overview?.recentAuditEvents.length ?? 0})
                </h2>
                <div className="space-y-2 text-xs">
                  {overview?.recentAuditEvents.slice(0, 15).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/60 px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]/60"
                    >
                      <div>
                        <span className="font-semibold">{ev.summary}</span>{" "}
                        <span className="text-[#52525B] dark:text-[#9CA3AF]">
                          • by {ev.actorName} ({ev.operation})
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-[#52525B]">
                        {formatInstitutionDateTime(ev.createdAtIso, overview?.institutionTimezone)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <div className="xl:col-span-4">
              <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6]/12 text-[#3B82F6]">
                    <Edit3 className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold tracking-tight">
                      Amend Finalized Record
                    </h2>
                    <p className="truncate text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                      Cross-teacher override (audit-tracked)
                    </p>
                  </div>
                </div>

                {finalizedSessions.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F5F6F8]/60 p-4 text-center text-xs text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F]/50 dark:text-[#9CA3AF]">
                    No finalized sessions yet.
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleQuickAmend(e)} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                        Session
                      </label>
                      <select
                        value={selectedAmendSession?.id ?? ""}
                        onChange={(e) => setAmendSessionId(e.target.value)}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 text-xs font-medium dark:border-[#262626] dark:bg-[#1F1F1F]"
                      >
                        {finalizedSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.academicDate} • H{String(s.periodSeq).padStart(2, "0")} – {s.subjectCode}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                        Student
                      </label>
                      <select
                        value={selectedAmendStudent?.id ?? ""}
                        onChange={(e) => setAmendStudentId(e.target.value)}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 text-xs font-medium dark:border-[#262626] dark:bg-[#1F1F1F]"
                      >
                        {eligibleAmendStudents.map((stu) => (
                          <option key={stu.id} value={stu.id}>
                            Roll {String(stu.rollNo).padStart(2, "0")} – {stu.displayName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                        Change To
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setAmendStatus("present")}
                          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border py-2 text-xs font-semibold transition ${
                            amendStatus === "present"
                              ? "border-[#15803D] bg-[#15803D] text-white"
                              : "border-[#16A34A]/30 bg-[#16A34A]/12 text-[#166534] dark:text-[#4ADE80]"
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() => setAmendStatus("absent")}
                          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full border py-2 text-xs font-semibold transition ${
                            amendStatus === "absent"
                              ? "border-[#DC2626] bg-[#DC2626] text-white"
                              : "border-[#EF4444]/30 bg-[#EF4444]/12 text-[#B91C1C] dark:text-[#F87171]"
                          }`}
                        >
                          <X className="h-3.5 w-3.5 stroke-[2.5]" />
                          Absent
                        </button>
                      </div>
                      <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {(["late", "excused"] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setAmendStatus(s)}
                            className={`whitespace-nowrap rounded-full border py-1.5 text-[11px] font-semibold capitalize transition ${
                              amendStatus === s
                                ? "border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-[#111111]"
                                : "border-[#E5E7EB] bg-[#F5F6F8] text-[#52525B] dark:border-[#262626] dark:bg-[#1F1F1F] dark:text-[#9CA3AF]"
                            }`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#9CA3AF]">
                        <label>Reason (Required)</label>
                        <span className="font-mono">{amendReason.length} / 200</span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={200}
                        required
                        value={amendReason}
                        onChange={(e) => setAmendReason(e.target.value)}
                        placeholder="Student was present (recording error)."
                        className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 text-xs focus:border-[#111111] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#262626] dark:bg-[#1F1F1F] dark:focus:bg-[#1F1F1F]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busy || amendReason.trim().length < 3}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111111] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-black/85 disabled:opacity-50 dark:bg-white dark:text-[#111111]"
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      Save Amendment
                    </button>
                  </form>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ==================== 6. CALENDAR EXCEPTIONS VIEW ==================== */}
        {activeTab === "exceptions" && (
          <div className="grid gap-5 lg:grid-cols-2">
            <form
              onSubmit={(e) => void handleAddException(e)}
              className="space-y-3.5 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]"
            >
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <CalendarOff className="h-4 w-4 text-[#3B82F6]" />
                Add Single-Date Exception / Extra Class / Holiday
              </h2>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Academic Date</label>
                  <input
                    type="date"
                    required
                    value={exDate}
                    onChange={(e) => setExDate(e.target.value)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Type</label>
                  <select
                    value={exType}
                    onChange={(e) =>
                      setExType(
                        e.target.value as
                          | "extra_session"
                          | "swap"
                          | "time_shift"
                          | "cancellation"
                          | "holiday",
                      )
                    }
                    className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                  >
                    <option value="extra_session">Extra / Special Class</option>
                    <option value="swap">Swap Teacher / Subject</option>
                    <option value="time_shift">Shift Hour Time</option>
                    <option value="cancellation">Cancel Hour</option>
                    <option value="holiday">Confirm Holiday</option>
                  </select>
                </div>
              </div>

              {exType !== "holiday" && (
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="mb-1 block font-semibold">Hour #</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={exSeq}
                      onChange={(e) => setExSeq(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                    />
                  </div>
                  {(exType === "extra_session" || exType === "swap") && (
                    <>
                      <div>
                        <label className="mb-1 block font-semibold">Subject</label>
                        <select
                          value={exSubject}
                          onChange={(e) => setExSubject(e.target.value)}
                          className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                        >
                          {overview?.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block font-semibold">Faculty</label>
                        <select
                          value={exTeacher}
                          onChange={(e) => setExTeacher(e.target.value)}
                          className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-2 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                        >
                          {overview?.teachers.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.displayName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </div>
              )}

              {(exType === "extra_session" || exType === "time_shift") && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="mb-1 block font-semibold">Start Time</label>
                    <input
                      type="time"
                      value={exStart}
                      onChange={(e) => setExStart(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold">End Time</label>
                    <input
                      type="time"
                      value={exEnd}
                      onChange={(e) => setExEnd(e.target.value)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                    />
                  </div>
                </div>
              )}

              <div className="text-xs">
                <label className="mb-1 block font-semibold">Reason *</label>
                <input
                  type="text"
                  required
                  value={exReason}
                  onChange={(e) => setExReason(e.target.value)}
                  placeholder="e.g. University holiday, extra lab session, faculty swap..."
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                Save Schedule Exception
              </button>
            </form>

            <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
              <h2 className="mb-3 text-sm font-bold">
                Recorded Calendar Exceptions ({overview?.calendarExceptions.length ?? 0})
              </h2>
              {!overview || overview.calendarExceptions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E5E7EB] p-6 text-center text-xs text-[#52525B] dark:border-[#262626]">
                  No calendar exceptions added yet.
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {overview.calendarExceptions.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 px-3 py-2.5 dark:border-[#262626] dark:bg-[#1F1F1F]/70"
                    >
                      <div>
                        <div className="font-semibold">
                          {ex.academicDate} •{" "}
                          <span className="uppercase">{ex.type.replace("_", " ")}</span>
                          {ex.targetPeriodSeq ? ` (H${ex.targetPeriodSeq})` : ""}
                        </div>
                        <div className="text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                          {ex.reason}
                        </div>
                      </div>
                      <StatusPill
                        variant={ex.type === "holiday" ? "holiday" : "partial"}
                        label={ex.type === "holiday" ? "HOLIDAY" : "ACTIVE"}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== 7. REPORTS VIEW ==================== */}
        {activeTab === "reports" && (
          <div className="space-y-5">
            <section className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <h2 className="text-sm font-bold">Student Attendance Summary CSV</h2>
                <p className="mt-1 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Exports all {overview?.studentHealth.length ?? 54} students with roll numbers, candidate codes, attended counts, and overall percentages.
                </p>
                <button
                  type="button"
                  onClick={handleExportRosterCsv}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Student CSV
                </button>
              </div>

              <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <h2 className="text-sm font-bold">Hour &amp; Faculty Sync CSV</h2>
                <p className="mt-1 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Exports all finalized and collecting roll-call sessions across all faculty and subjects.
                </p>
                <button
                  type="button"
                  onClick={handleExportLogsCsv}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Session CSV
                </button>
              </div>

              <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
                <h2 className="text-sm font-bold">Amendment Audit CSV</h2>
                <p className="mt-1 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Exports immutable post-finalization edits with actor names, before/after status, and reasons.
                </p>
                <button
                  type="button"
                  onClick={handleExportRevisionsCsv}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Audit CSV
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
                <BookOpen className="h-4 w-4 text-[#16A34A]" />
                Enrolled Courses &amp; Faculty Matrix ({overview?.subjects.length ?? 12} Subjects)
              </h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {overview?.subjects.map((sub) => {
                  const facultyNames = sub.assignedTeacherUserIds
                    .map((id) => teacherById.get(id)?.displayName)
                    .filter(Boolean)
                    .join(" & ");
                  const enrolled = (overview.studentHealth ?? []).filter(
                    (s) =>
                      s.enrollmentStatus === "active" &&
                      (s.enrolledSubjectIds.length === 0 ||
                        s.enrolledSubjectIds.includes(sub.id)),
                  ).length;
                  return (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-3 text-xs dark:border-[#262626] dark:bg-[#1F1F1F]/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#1D4ED8] dark:text-[#60A5FA]">
                          {sub.code}
                        </span>
                        <span className="rounded-full bg-[#16A34A]/12 px-2 py-0.5 text-[10px] font-semibold text-[#166534] dark:text-[#4ADE80]">
                          {enrolled} students
                        </span>
                      </div>
                      <div className="mt-1 font-semibold">{sub.name}</div>
                      <div className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#9CA3AF]">
                        {facultyNames || "Assigned Faculty"}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* ==================== 5B. CORRECTIONS VIEW ==================== */}
        {activeTab === "corrections" && (
          <section className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <MessageSquareWarning className="h-4 w-4 text-[#F59E0B]" />
                  Student Correction Requests ({overview?.pendingCorrections.length ?? 0})
                </h2>
                <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#9CA3AF]">
                  Review discrepancies reported by students and resolve with Present, Excused, or Reject.
                </p>
              </div>
            </div>

            {!overview || overview.pendingCorrections.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E5E7EB] p-8 text-center text-xs text-[#52525B] dark:border-[#262626]">
                All clear — no pending student correction requests.
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pendingCorrections.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-4 text-xs dark:border-[#262626] dark:bg-[#1F1F1F]/60"
                  >
                    <div>
                      <div className="font-semibold">
                        Roll #{String(c.rollNo).padStart(2, "0")} • {c.studentName} —{" "}
                        {c.academicDate} H{c.periodSeq} (
                        {subjectById.get(c.subjectId)?.code ?? c.subjectId})
                      </div>
                      <div className="mt-0.5 text-[#52525B] dark:text-[#9CA3AF]">
                        Currently: {c.currentStatus.toUpperCase()} • Reason: {c.reason}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleResolveCorrection(c.id, "approved", "present")
                        }
                        className="inline-flex items-center gap-1 rounded-full bg-[#15803D] px-3 py-1.5 font-semibold text-white hover:bg-[#166534]"
                      >
                        <Check className="h-3 w-3" />
                        Approve Present
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleResolveCorrection(c.id, "approved", "excused")
                        }
                        className="rounded-full bg-[#2563EB] px-3 py-1.5 font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        Excused
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResolveCorrection(c.id, "rejected")}
                        className="inline-flex items-center gap-1 rounded-full border border-[#EF4444]/40 px-3 py-1.5 font-semibold text-[#B91C1C] dark:text-[#F87171]"
                      >
                        <X className="h-3 w-3" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ==================== 8. SETTINGS VIEW ==================== */}
        {activeTab === "settings" && (
          <section className="max-w-2xl space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xs dark:border-[#1F1F1F] dark:bg-[#111111]">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <Settings className="h-4 w-4 text-[#3B82F6]" />
              Class &amp; Policy Profile
            </h2>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F6F8] px-3.5 py-2.5 dark:bg-[#1F1F1F]">
                <span className="text-[#52525B] dark:text-[#9CA3AF]">Institution</span>
                <span className="text-right font-semibold">
                  {overview?.institutionName ?? "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F6F8] px-3.5 py-2.5 dark:bg-[#1F1F1F]">
                <span className="text-[#52525B] dark:text-[#9CA3AF]">Class / Programme</span>
                <span className="text-right font-semibold">
                  {overview?.classroom.name ?? "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F6F8] px-3.5 py-2.5 dark:bg-[#1F1F1F]">
                <span className="text-[#52525B] dark:text-[#9CA3AF]">Target Attendance</span>
                <span className="font-semibold text-[#166534] dark:text-[#4ADE80]">
                  ≥ {overview?.attendancePolicy?.requiredPercentage ?? 75}% Overall &amp; Per-Subject
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F6F8] px-3.5 py-2.5 dark:bg-[#1F1F1F]">
                <span className="text-[#52525B] dark:text-[#9CA3AF]">Timezone</span>
                <span className="font-mono font-semibold">
                  {overview?.institutionTimezone ?? "UTC"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F6F8] px-3.5 py-2.5 dark:bg-[#1F1F1F]">
                <span className="text-[#52525B] dark:text-[#9CA3AF]">Faculty Assigned</span>
                <span className="font-semibold">{overview?.teachers.length ?? 0} Staff</span>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Edit Student Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-2xl dark:border-[#262626] dark:bg-[#111111]">
            <h2 className="text-base font-bold">
              Edit Student ({editingStudent.studentCode})
            </h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">Roll No</label>
                <input
                  type="number"
                  min={1}
                  value={editRoll}
                  onChange={(e) => setEditRoll(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Full Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2 dark:border-[#262626] dark:bg-[#1F1F1F]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="rounded-full border border-[#E5E7EB] bg-[#F5F6F8] px-4 py-2 text-xs font-semibold dark:border-[#262626] dark:bg-[#1F1F1F]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveStudentEdit()}
                className="rounded-full bg-[#111111] px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-[#111111]"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
