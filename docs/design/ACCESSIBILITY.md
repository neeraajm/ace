# Accessibility Overview

This document outlines the accessibility patterns currently implemented in **ACE (Adaptive Campus Ecosystem)** alongside verified gaps requiring future improvement.

> **Evaluation Scope Notice:** No formal third-party audit, formal WCAG conformance certification, or full manual screen-reader test suite has been completed yet. Statements below describe implemented code behavior alongside a local Chrome `axe-core` WCAG 2.0/2.1 A/AA check.

---

## 1. Implemented Accessibility Support

- **Semantic HTML & Landmarks:** Pages and shells (`AppShell.tsx`, portal tabs) use structural `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, and native `<button type="button">` / `<button type="submit">` elements rather than clickable `<div>` containers for primary actions.
- **Non-Color Status Indicators:** Attendance tiles, status pills (`StatusPill.tsx`), calendar swatches, and teacher roll-grid squares pair semantic colors with explicit icons (`Check`, `X`, `Clock`, `Sun`, `ShieldCheck`), letter markers (`✕`, `L`, `E`), dashed borders for pending/excused states, or visible labels.
- **ARIA Attributes & Live Regions:**
  - Expandable schedule and session cards expose `aria-expanded` and descriptive labels (`Toggle session details`).
  - Bottom navigation items mark active screens with `aria-current="page"`.
  - Notification trigger uses `aria-expanded`, `aria-haspopup="dialog"`, and unread counts inside `aria-label`.
  - Modals (`AboutAceDialog`, `ChangePasswordDialog`, notifications popover) declare `role="dialog"` / `aria-modal="true"` with `Escape` key dismissal and initial focus management (`closeBtnRef.current?.focus()` / `currentInputRef.current?.focus()`).
  - Student Profile clipboard copy feedback announces updates politely via `<div className="sr-only" aria-live="polite">`.
  - Decorative icons include `aria-hidden="true"`.
- **Keyboard Focus Visibility:** Interactive controls in headers, navigation, profile rows, and dialogs configure `focus-visible` outline styles (`focus-visible:outline-2 focus-visible:outline-offset-2`) or high-contrast border focus rings.
- **Reduced Motion Respect:** `globals.css` disables calendar directional blur animations and theme transition durations inside `@media (prefers-reduced-motion: reduce)`.
- **Responsive Viewport & Safe Areas:** Sets standard viewport metadata (`width: "device-width", initialScale: 1`) without disabling pinch-zoom (`userScalable` unrestricted), and respects mobile bottom safe-area insets (`env(safe-area-inset-bottom)`).

---

## 2. Known Limitations & Areas for Improvement

1. **Modal Focus Trapping:** Several custom modals/bottom sheets (including the Student sheet and Amend modal in `apps/web/src/app/teach/session/[sessionId]/page.tsx` and Edit Student modal in `apps/web/src/app/class-teacher/page.tsx`) close on backdrop click but do not yet trap `Tab` focus strictly inside the dialog or restore focus uniformly on close across every dialog.
2. **Chart Screen-Reader Summaries:** The custom SVG Attendance Trend and Subject Comparison charts render visual SVG tooltips and points; adding more comprehensive `aria-label` tabular fallback descriptions or keyboard arrow stepping across trend points would further improve screen-reader clarity.
3. **Long-Press Touch Alternative:** In the Roll Grid view on mobile, marking `Late` or `Excused` relies on long-press (`420ms`) or right-click (`onContextMenu`); keyboard users can alternatively switch to **Student List view**, which provides explicit **Options** buttons per row.
4. **Automated Contrast & Viewport Coverage (`axe-core`):** An earlier Chrome `axe-core` pass flagged 31 `color-contrast` violations across Student, Teacher Roll Call, Class Teacher Hub, and Profile footer elements. All contrast tokens were remediated (neutral light secondary text `#52525B`, dark-mode `#9CA3AF`, emerald green `#166534` / `#15803D`, deep amber `#92400E` with `#111111` ink on solid `#F59E0B`, rich cobalt `#1D4ED8` / `#1E40AF` / `#2563EB`, deep crimson `#991B1B` / `#DC2626`, opaque KPI card sub-labels, and `aria-label="Sign out"` across desktop/mobile headers). A follow-up headless Chromium + `axe-core` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) verification across 25 rendered views/states (Sign In, Student Home/Calendar/Timetable/Stats/Profile, Teacher Dashboard/Roll Grid/Student List, offline-logout guard dialog, and Class Teacher Hub Overview/Students across light/dark themes and `320px`/`390px`/`1280px` viewports) reported **0 violations** and **0 px horizontal overflow**. Automated `axe-core` execution is not yet integrated into CI, and manual VoiceOver/TalkBack verification remains outstanding.
