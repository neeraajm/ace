# Student User Guide

This guide covers all workflows available in the Student Portal (`/student`).

---

## 1. Signing In

1. Open `/login` in your browser or installed PWA.
2. Enter your **Candidate Code / Login ID** and password, then click **Sign In**.
3. On initial login with an administrator-issued temporary password, open **Profile -> Change Password** to set a personal password.

---

## 2. Navigation Overview

- **Mobile (`< 640px`):** Fixed bottom navigation bar with four destinations: **Home**, **Calendar**, **Timetable**, and **Stats**.
- **Desktop (`>= 640px`):** Pill tab switcher along the top of the workspace (**Home**, **Calendar**, **Timetable**, **Stats**).
- **Top Header (All Sizes):**
  - **ACE logo/wordmark:** Returns directly to **Home**.
  - **Bell button:** Opens **Notifications** showing contextual alerts (low/approaching overall or subject attendance warnings and recent correction request outcomes).
  - **Initials Avatar (top right):** Opens **Profile**.

---

## 3. Home Tab

1. **Live Hour Card:** Displays real-time progress for the active academic hour (or active break duration, next scheduled class before hours start, completed hours summary after school, or holiday/no-class state). Tap the card header or chevron to expand course code, full subject title, and assigned faculty.
2. **Today's Attendance Card:** Shows one status tile per scheduled hour (`H1`, `H2`, ...): `Present` (green check), `Absent` (red cross), `Late` (amber), `Excused`, `Awaiting roll call`, `Upcoming`, or `Cancelled`. Unconfirmed sessions remain awaiting roll call. Tapping a tile jumps to the **Calendar** view for today.
3. **Attendance Overview Card:** Shows overall attendance percentage, target comparison badge (`Above target`, `Approaching target`, `Below target`), present/absent counts, or consecutive classes needed when below target. Clicking opens **Stats**.
4. **Contextual Alerts & This Month Preview:** Highlights urgent threshold warnings and displays a compact current-month preview grid with **View Calendar**.

---

## 4. Calendar Tab & Correction Requests

1. **Month Browser:** Browse months with **Previous month** / **Next month** arrows or click the **Jump to date** squircle icon to open the custom year-wheel + month + day picker (years `2020` through the current year in your institution's configured IANA timezone).
2. **Day Selection:** Tap any date cell to load the **Daily Attendance Breakdown** below.
3. **Hour Details & Corrections:** Expand any hour card to inspect course code, full subject name, time range, and marking faculty.
4. **Submitting a Correction Request:** On finalized hours where you believe a status was recorded incorrectly, enter a brief explanation (`>= 4` characters) and submit a correction request. Pending and resolved outcomes appear on both the card and notifications.

---

## 5. Timetable Tab

- Switch weekday tabs (**MON | TUE | WED | THU | FRI**).
- Toggle **Show breaks** (OFF by default, persisted in `localStorage`) to insert or hide scheduled intervals (short 5-minute transitions, morning break, lunch break).
- During college hours on the matching academic day, the active hour's timestamp rail and node highlight green.
- Tap any subject card to expand course code, full course name, and assigned faculty.

---

## 6. Stats Tab

- **Subject-wise Attendance:** Lists each enrolled course with attended/conducted hours, target margin indicator, and percentage.
- **Subject Comparison Chart:** Visual bar chart comparing subjects against the required percentage line.
- **Attendance Trend:** Interactive cumulative attendance line chart selectable between **Overall** and individual subjects. Hover/tap/focus points to inspect date, cumulative ratio, and percentage. If recorded hours exist without synchronized trend data, use **Refresh** inside the sync alert card.

---

## 7. Profile & Account Management

Tap your top-right initials avatar to access:

- **Student Identity & Academic Information:** Displays your formatted class-scoped roll number (e.g., `CLASSCODE_42`), candidate/student code with one-click copy, and institution short name.
- **Preferences -> Appearance:** Switch between **Light**, **Dark**, and **System** themes (`attendance-theme` preference).
- **Security -> Change Password:** Update your password (requires current password; 8–128 chars with at least one letter and one number). Updating invalidates prior active cookies across other browsers/devices.
- **About ACE:** Displays application name (`ACE — Adaptive Campus Ecosystem`) and built `Version` (`NEXT_PUBLIC_APP_VERSION`).
- **Sign Out:** Clears your `att_session` cookie and redirects to `/login`.
