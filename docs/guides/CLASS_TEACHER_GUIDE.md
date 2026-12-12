# Class Teacher User Guide

This guide documents all workflows inside the **ACE Class Teacher Hub** (`/class-teacher`). Only the designated **Class Teacher** (`classes.classTeacherUserId`) or an **Admin** may access `/class-teacher` and its management APIs.

---

## 1. Navigating the Class Teacher Hub

The left sidebar (mobile drawer on smaller viewports) organizes workflows into eight sections, plus quick navigation to **Teacher Roll Call** (`/teach`) and **Sign Out**:

1. **Dashboard**
2. **Timetable**
3. **Students**
4. **Hour Logs**
5. **Corrections**
6. **Exceptions**
7. **Reports**
8. **Settings**

---

## 2. Dashboard (`Overview`)

- **Four KPI Cards:**
  - *Hours Submitted Today* (`finalizedHours / totalHours` and session batches)
  - *Today's Attendance* (rate across finalized sessions + absentee count)
  - *Students Below 75%* (click jumps to **Students** filtered to low-attendance rows)
  - *Correction Requests* (click jumps to **Corrections**)
- **Today's Period Monitor:** Live status of all scheduled hours across every faculty member and subject in the class. Teachers/Class Teachers can jump directly into any hour session.
- **Quick Amend Finalized Period (Right Bento Panel):** Select any finalized session for the day, choose an enrolled student from that session's snapshot, set the new status (`Present`, `Absent`, `Late`, `Excused`), and enter a mandatory audit reason (`>= 3` characters) to create an append-only revision even on sessions submitted by another subject teacher.
- **Today's Absentees Strip:** Lists students currently marked absent in confirmed hours today.

---

## 3. Timetable (`Update Recurring Weekly Slot`)

- Add or supersede weekly recurring rules (`Day`, `Hour #`, `Subject`, `Assigned Faculty`, `Start` / `End` `HH:mm`, and `Effective From` `YYYY-MM-DD`).
- Enforces **non-retroactive versioning**: `Effective From` cannot precede today in your institution's configured IANA timezone and cannot target a date that already contains finalized sessions. Prior overlapping active rules automatically close with `effectiveTo = effectiveFrom - 1 day`.

---

## 4. Exceptions (`Single-Date Changes & Holidays`)

Add one-off academic calendar exceptions scoped cleanly to one date without altering weekly recurring rules:

- **Extra / Special Class (`extra_session`)**: Adds an additional hour (`Hour #`, `Subject`, `Faculty`, optional times).
- **Swap Teacher / Subject (`swap`)**: Replaces the teacher or subject at `Hour #`.
- **Shift Hour Time (`time_shift`)**: Updates start/end times for `Hour #`.
- **Cancel Hour (`cancellation`)**: Marks `Hour #` cancelled (cancelled hours do not penalize student attendance denominators).
- **Confirm Holiday (`holiday`)**: Marks the entire academic date as a confirmed non-working holiday.

---

## 5. Students (`Roster Management & CSV Import`)

- **Add Single Student:** Enroll a student with numeric `Roll`, `Candidate Code`, and `Full student name`.
- **Bulk CSV Roster Import:** Paste CSV rows formatted as `roll_no,student_code,display_name`. Always click **Preview CSV** first to verify parsed row counts and duplicate validation errors, then **Commit Import**.
- **Search, Filter & Edit:** Filter enrolled students by query or **Below 75%**, click edit on an existing row to adjust roll number or display name, or deactivate/reactivate enrollment (`active` / `inactive`). Past session snapshots remain unaltered.

---

## 6. Hour Logs (`Sessions`, `Revisions` & `Audit Events`)

- Inspect all recent class sessions filtered by `All`, `Finalized`, or `Collecting`.
- View chronological **Amendment Revisions** (`previousStatus -> newStatus`, actor name/role, reason) and operational **Audit Events**.

---

## 7. Corrections (`Pending Request Queue`)

Review discrepancies raised by students against finalized records and resolve each pending request with one action:

- **Approve Present:** Marks request `approved`, updates the record to `present`, and logs both a `StoredRevision` and `audit_events` entry.
- **Excused:** Marks request `approved`, updates the record to `excused`, and logs a revision + audit event.
- **Reject:** Marks request `rejected` cleanly with resolution note while preserving the existing recorded attendance status.

---

## 8. Reports & Settings

- **CSV Exports:** Download client-generated CSV exports directly from browser memory:
  - `Student Attendance Summary CSV`
  - `Hour & Faculty Sync CSV`
  - `Amendment Audit CSV`
- **Enrolled Courses & Faculty Matrix:** Inspect enrolled student counts and assigned co-faculty per subject.
- **Class & Policy Profile (`Settings`):** Read-only view displaying institution name, programme metadata, target threshold (`75%` default), configured institutional IANA timezone, and assigned staff count.
