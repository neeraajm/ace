# ACE Screenshot Gallery (`0.1.0` Pre-Release Baseline)

All screenshots below were captured directly from a production `next start` build backed by disposable local PostgreSQL 18 seeded with the synthetic **`ACE Demo College` (`ADC`)** dataset (`2` classes, `42` students, `7` staff accounts, `10` subjects). Mobile views use a `390 × 844` CSS pixel viewport (`@2x` DPR); desktop views use `1280 × 800` CSS pixels (`@2x` DPR). All captures strip embedded file metadata and contain **only synthetic accounts and attendance data**.

---

## Student Portal (`/student`)

| Home (Dark) | Calendar & Day Breakdown | Timetable Timeline | Statistics & Trend |
|---|---|---|---|
| <img src="../assets/screenshots/v0.1.0/student-home-dark.webp" alt="ACE Student Home in dark mode showing weekend status card, 80.0% overall attendance overview, subject warnings, and bottom navigation" width="200" /> | <img src="../assets/screenshots/v0.1.0/student-calendar-dark.webp" alt="ACE Student Calendar showing color-coded December 2026 days with squircle legends, monthly attendance bar, and Friday 11 December hour breakdown" width="200" /> | <img src="../assets/screenshots/v0.1.0/student-timetable-dark.webp" alt="ACE Student Timetable showing weekday tabs Monday through Friday and a vertically connected academic timeline" width="200" /> | <img src="../assets/screenshots/v0.1.0/student-trend-dark.webp" alt="ACE Student Statistics showing subject comparison bars against the 75% target and cumulative attendance trend chart" width="200" /> |

<details>
<summary>Additional Student Views (Subject Progress Bars, Profile &amp; Light Theme Parity)</summary>

| Subject Breakdown | Profile & Preferences | Light Theme (Student Home) |
|---|---|---|
| <img src="../assets/screenshots/v0.1.0/student-statistics-dark.webp" alt="ACE Student Statistics subject-wise progress bars showing percentages against the 75% target line" width="220" /> | <img src="../assets/screenshots/v0.1.0/student-profile-dark.webp" alt="ACE Student Profile showing synthetic student identity card, roll number, light dark system theme switcher, and password settings" width="220" /> | <img src="../assets/screenshots/v0.1.0/student-home-light.webp" alt="ACE Student Home rendered in crisp light theme with monochrome surfaces and semantic status badges" width="220" /> |

</details>

---

## Teacher Roll Call (`/teach`, `/teach/session/[sessionId]`)

| Scheduled Hours (`/teach`) | 6-Column Mobile Roll Grid | Student Card / List View |
|---|---|---|
| <img src="../assets/screenshots/v0.1.0/teacher-dashboard-dark.webp" alt="ACE Teacher Dashboard displaying scheduled class sessions with time slots, enrolled counts, and status pills" width="240" /> | <img src="../assets/screenshots/v0.1.0/teacher-attendance-grid-dark.webp" alt="ACE Teacher 6-column mobile roll number grid displaying 24 students, compact header, interactive summary filters, and absentee indicators" width="240" /> | <img src="../assets/screenshots/v0.1.0/teacher-attendance-list-dark.webp" alt="ACE Teacher Student List view showing roll numbers, synthetic student names, student codes, status badges, and Amend controls" width="240" /> |

---

## Class Teacher Hub (`/class-teacher`)

### Live Hour Monitor & KPI Dashboard

<p align="center">
  <img src="../assets/screenshots/v0.1.0/class-teacher-overview-dark.webp" alt="ACE Class Teacher Hub desktop dashboard displaying navigation sidebar, KPI summary cards, cross-teacher Today's Hour Monitor, and Today's Absentees panel" width="840" />
</p>

### Student Roster & Bulk CSV Onboarding

<p align="center">
  <img src="../assets/screenshots/v0.1.0/class-teacher-roster-dark.webp" alt="ACE Class Teacher Students view displaying single-student enrollment, bulk CSV roster preview/import controls, and student attendance table" width="840" />
</p>

---

## Authentication (`/login`)

<p align="center">
  <img src="../assets/screenshots/v0.1.0/login-dark.webp" alt="ACE Sign-In screen in dark mode with ACE brand mark, credential fields, and AGPL-3.0-only source disclosure footer" width="250" />
</p>

---

## Asset Summary (Pre-Release Baseline)

The gallery contains 13 WebP images. During Milestone 18 and 18.1 (12 December 2026), seven images were updated from verified production builds (`login-dark`, `student-statistics-dark`, and `student-trend-dark` for the login hint and chart tick spacing; `student-home-light`, `teacher-dashboard-dark`, `teacher-attendance-grid-dark`, and `teacher-attendance-list-dark` for WCAG contrast token updates). All 13 published images preserve metadata-stripped `@2x` DPR dimensions (`780 × 1688` mobile, `2560 × 1600` desktop) and verified layout geometry across `320`, `360`, `390`, `430`, `768`, and `1280` CSS pixels.

Return to [README.md](../../README.md) or [ACE Documentation Index](../README.md).
