# Coding Standards

These conventions mirror the structure and static checks enforced across **ACE**.

---

## 1. File & Directory Naming

- React components and feature views: `PascalCase.tsx` (`HomeLiveCard.tsx`, `StudentProfileView.tsx`)
- Non-component TypeScript modules, hooks, tests, and config: `kebab-case.ts` (`schedule-resolver.ts`, `use-session-sync.ts`, `json-store.ts`)
- Next.js App Router special files: framework names (`page.tsx`, `layout.tsx`, `route.ts`, `manifest.ts`, `globals.css`)
- Documentation files: `SCREAMING_SNAKE_CASE.md` inside structured `docs/` subdirectories (or lowercase `README.md`)
- First-party source, script, and test files carry standard two-line headers (`SPDX-FileCopyrightText: 2026 Neeraj M` and `SPDX-License-Identifier: AGPL-3.0-only`); keep fixtures in `apps/web/src/server/fixtures/` strictly synthetic and never commit external institutional datasets or hand-edit generated asset outputs.

---

## 2. Modular Feature Architecture & Import Boundaries

- Group feature domain logic, client hooks, and UI inside `apps/web/src/features/<feature>/`.
- Keep truly shared UI primitives (`BrandMark`, `InitialsAvatar`, `AppShell`, `ThemeProvider`, `StatusPill`) in `apps/web/src/components/`.
- **Strict Client/Server Separation:**
  - Client files (`src/components/**`, `src/features/**/components/**`, `src/features/**/client/**`, `src/app/**/page.tsx`, `src/app/layout.tsx`) must never import `@/server/*`, `@/db/*`, or `@/features/*/server/*`.
  - Enforced automatically by `no-restricted-imports` in [`apps/web/eslint.config.mjs`](../../apps/web/eslint.config.mjs).
  - Put shared request/response types in client-safe `features/*/types.ts` files.
- Keep `src/lib/` reserved strictly for cross-cutting pure utilities (e.g., institutional IANA time helpers, logo geometry, theme preference parsing).

---

## 3. TypeScript & React Guidelines

- TypeScript runs in `"strict": true` mode (`noEmit` + `tsc --noEmit` alongside Next's `next typegen`). Avoid `any` unless unavoidable at runtime boundaries; narrow parsed JSON explicitly.
- Keep client components minimal with explicit `"use client"` directives only when hooks/DOM APIs are needed.
- Honor user reduced-motion preferences (`prefers-reduced-motion`) in animated CSS transitions and SVG/wheel scroll effects.

---

## 4. API Validation, Error Handling & Authorization

1. Always check `getAuthenticatedUser()` at the top of protected handlers in `src/app/api/v1/` and return `unauthorizedResponse()` (`401`) if null.
2. Validate request bodies with `zod` (`safeParse`) before invoking service methods; return explicit `400` JSON errors on malformed input.
3. Enforce role and class scoping inside `AttendanceService` using shared guards (`canAmendPeriodRecord()`, `canResolveCorrection()`, `canManageClassTimetable()`), returning explicit `403` / `404` / `409` statuses cleanly.
4. Keep route handlers thin—do not embed SQL or multi-step domain transactions directly inside `route.ts`.

---

## 5. Timezone & Data Integrity Conventions

- **Never** use `new Date().toISOString().slice(0, 10)` or hardcoded offsets (`Asia/Kolkata` / `+05:30`) for institutional calendar days or edit cutoffs. Always require an explicit IANA `timezone` and use [`apps/web/src/lib/time/institutional-time.ts`](../../apps/web/src/lib/time/institutional-time.ts) (with `resolveScheduleForDate` / `validateNonRetroactiveEdit` in `features/timetable/schedule-resolver.ts`).
- Never allow timetable rules or schedule exceptions to overwrite historical finalized sessions (`validateNonRetroactiveEdit()`).
- Never count provisional (`collecting`, `verifiedAtIso === null`) sessions in official student attendance metrics or trend charts (`isSessionOfficiallyCounted()`).

---

## 6. Formatting & Documentation Hygiene

- Respect `.editorconfig` (UTF-8, LF line endings, 2-space indentation for TS/JSON/YAML).
- Document notable behavioral changes under `## [Unreleased]` in [`CHANGELOG.md`](../../CHANGELOG.md) and update affected `docs/` guides before opening a pull request.
