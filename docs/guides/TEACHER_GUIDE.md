# Teacher User Guide

This guide covers daily roll-call and attendance workflows for faculty (`teacher` and `class_teacher`) inside **ACE** on `/teach` and `/teach/session/[sessionId]`.

---

## 1. Viewing Your Schedule (`/teach`)

1. Sign in at `/login`. Subject teachers land on `/teach` automatically (Class Teachers can switch from the Class Teacher Hub sidebar via **Teacher Roll Call**).
2. Choose an academic date if checking another day (defaults to today in your institution's configured IANA timezone).
3. Toggle **My Hours Only** to filter between all class slots or subjects assigned to you.
4. Scheduled hours highlight the currently active slot (`Live`), next upcoming slot, and current session lifecycle badge:
   - `Not taken`: No session verified yet
   - `In progress`: Session opened or exceptions toggled, awaiting confirmation
   - `Recorded`: Verified by teacher; still directly editable until cutoff
   - `Locked`: Past direct edit cutoff; updates require **Amend** with a reason
   - `Cancelled`: Hour cancelled via schedule exception

---

## 2. Opening & Taking 1-Tap Roll Call (`/teach/session/[sessionId]`)

1. Click **Open Hour** (or **Continue / View**) on the period card to open `/teach/session/[sessionId]`.
2. Opening a period initializes active enrolled students provisionally as **Present** in `collecting` state without adding official student attendance records yet.
3. **Header Summary & Metadata:** Shows class label, subject name, current hour, date, sync status (`All changes saved`, `Saving...`, `Offline · Changes queued`, `Sync failed · Retry`, `Attendance locked`), and expandable details (course code, batch code, faculty, late/excused split, edit cutoff window).
4. **Interactive Summary Cards (Single Row):** Tap **Total**, **Present**, **Absent**, or **Other** (`Late` + `Excused`) to filter the view by status. Tap an active filter card again to reset to **Total**.
5. **Views & Search:** Search by student name or roll number, and toggle between **Roll Grid view** (compact numbered tiles: 6 columns on mobile, expanding up to 12 columns on desktop) and **Student List view**.
6. **Marking Attendance:**
   - **Single tap / click** on a tile or row toggles between **Present** and **Absent**.
   - **Long press (~420ms)**, **right-click**, or clicking **Options** (in List view) opens the student detail sheet to choose **Present**, **Absent**, **Late**, or **Excused**.

---

## 3. Auto-Sync & Offline Behavior

- Toggling students queues optimistic mutations locally and batches incremental sync calls (`~350ms` debounce) to `POST /api/v1/sessions/[sessionId]/sync`.
- While connectivity is unavailable, edits queue safely in IndexedDB (`ace_attendance_offline_v1`) scoped to your logged-in `userId` and `institutionId` (24-hour maximum local retention) and flush automatically when online or on your next visit to `/teach`.
- **Safe Sign-Out & Shared Devices:** Clicking **Sign Out** syncs pending changes automatically when online. If you are offline or sync fails, ACE warns you before signing out so you can **Stay Signed In**, **Retry Sync**, or explicitly **Discard & Sign Out** (wiping your local offline queue). Expired/revoked (`401`) sessions and signing in as a different user automatically purge unrecoverable or foreign-user local queue entries.
- **Verification Line:** Directly below the summary cards, the absentee summary (`Absent: 04, 20` or `No absentees`) updates live.

---

## 4. Confirming vs. Amending Attendance

### Confirming (Verifying) Attendance

Opening a session alone does **not** record official student attendance (even when all students are present). When roll call is verified, click **Confirm Attendance** (or **Confirm All Present** if zero exceptions). Status transitions to **Recorded** (`status = "finalized"`), making records count immediately on Student Home, Calendar, Stats, and Class Teacher views.

### Editing Before Cutoff (`Recorded`) vs. Amending After Cutoff (`Locked`)

- Before the session's `editableUntilIso` cutoff (default `23:59:59.999` on the session's academic date in your institution's IANA timezone, or `ATTENDANCE_EDIT_WINDOW_MINUTES`), teachers can modify statuses directly (`Recorded`).
- Once **Attendance locked** (`Locked`), direct edits close. Tap a student tile (or **Amend** in List view) to open the Amendment modal, select the updated status, and enter a mandatory audit reason (`>= 3` characters, or choose a preset reason). Amendments append permanently to `Amendment Revisions`.

---

## 5. Role Restrictions

- Subject teachers may sync, confirm, or amend **only** sessions they conducted or subjects assigned to them.
- Post-verification cross-teacher edits, weekly timetable editing, and class roster changes belong strictly to the assigned **Class Teacher** or **Admin** ([CLASS_TEACHER_GUIDE.md](./CLASS_TEACHER_GUIDE.md)).
