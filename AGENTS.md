# Canonical AI Agent & Engineering Instructions — ACE

This document is the canonical repository-wide instruction file for **ACE (Adaptive Campus Ecosystem)** across all AI coding tools (referenced directly by [CLAUDE.md](./CLAUDE.md)). Follow alongside [`apps/web/AGENTS.md`](./apps/web/AGENTS.md) for version-accurate Next.js 16 framework guidance (`node_modules/next/dist/docs/`).

---

## 1. Project Identity & Open-Source Attribution

- **Project Name:** ACE (**Adaptive Campus Ecosystem**)
- **Founder & Lead Maintainer:** Neeraj M (`@neeraajm`) — independent open-source project (never attribute to commercial organizations or institutions).
- **License & Version:** `AGPL-3.0-only` ([`LICENSE`](./LICENSE)); canonical SemVer version `0.1.0` synchronized across root `package.json`, `apps/web/package.json`, and `apps/web/package-lock.json` (`npm run version:check`).
- **Institutional Adaptability:** ACE must never embed institution-specific student/faculty rosters, registration or government IDs, real institution names, private course catalogs, or shared default passwords in public source, tests, docs, or screenshots. Bundled seed data is strictly synthetic (`ACE Demo College`).
- **Confidentiality & Naming Boundaries:** Any internal development codenames stay strictly private—never place them in public UI text, docs, or package metadata. Retain historical compatibility identifiers only where technical continuity requires (`att_session`, `.attendance-dev.json`, `attendance-theme`, `ace_attendance_offline_v1`, `/api/v1/me/attendance`, `AttendanceService`, and `attendance_*` database tables/enums).
- **Governance & Attribution:** Operate consistently with [GOVERNANCE.md](./GOVERNANCE.md), [MAINTAINERS.md](./MAINTAINERS.md), and [CONTRIBUTING.md](./CONTRIBUTING.md) (`DCO 1.1`). AI tools are never independent maintainers or governance authorities.

---

## 2. Engineering Standards & Module Architecture

- **Correctness First:** Prioritize authorization, transactional integrity, and data accuracy before micro-optimization. Base performance changes on measured benchmarks and query plans rather than speculation.
- **Explicit Domain Modeling & Simplicity:** Model attendance sessions, roster snapshots, timelines, and permissions cleanly without premature abstractions, unnecessary packages, or duplicated business logic; preserve existing HTTP API contracts wherever practical.
- **Modular Monolith Structure (`apps/web/src/`):**
  - `app/`: Next.js App Router views, dynamic root layout, and thin `/api/v1/*` handlers (`readBoundedJsonBody` + Zod validation + `getAuthenticatedUser()` + delegation to `AttendanceService`).
  - `components/`: Shared UI primitives only (`brand/` with `AceLogo`, `BrandMark`, `SourceLicenseNotice`; `layout/` with `AppShell`, `ThemeProvider`).
  - `features/`: Feature slices (`academics/`, `attendance/`, `auth/`, `profile/`, `timetable/`).
  - `db/`: Drizzle ORM client (`index.ts`), PostgreSQL schema (`schema.ts`), migration integrity/drift/runner/push guards (`migrations.ts`, `check-migrations.ts`, `migrate.ts`, `push.ts`), readiness probe (`readiness.ts`), exposure/environment guards (`storage-mode.ts`, `env-guard.ts`), synthetic seed (`seed.ts`), and dataset importer (`import-institution.ts`).
  - `server/`: Server-only `AttendanceService`, `PgWorkspaceStore`, `JsonWorkspaceStore`, safe error mapping (`api-errors.ts`), dataset schema/loader (`datasets/`), internal types, and synthetic demo fixtures (`fixtures/demo-college.json`).
  - `lib/`: Cross-cutting framework-independent helpers (`brand/logo-geometry.ts`, `security/headers.ts`, `legal/source-code.ts`, `theme-preference.ts`).
- **Strict Client/Server Separation:** Never import `@/server/*`, `@/db/*`, or `@/features/*/server/*` inside client components, client hooks, pages, or layouts (`npm run lint` enforces `no-restricted-imports`).
- **Unified Timezone:** Resolve academic calendar days (`YYYY-MM-DD`) and local hour slots cleanly through configurable IANA timezone helpers (`apps/web/src/features/timetable/schedule-resolver.ts`, `Asia/Kolkata` demo default).

---

## 3. Database Safety & Migration Discipline

- **Explicit Environment Separation:** Respect both `ACE_STORAGE_MODE` (`json` \| `postgres`) and explicit policy tiers (`ACE_DB_ENV` vs `ACE_APP_ENV`). Development, testing/preview, and institutional production databases must remain strictly isolated.
- **Zero Unauthorized Remote Mutations:** Never modify remote PostgreSQL instances, remote branches, or institutional databases without explicit maintainer authorization. Run destructive tests, integration suites, and schema benchmarks solely against disposable loopback PostgreSQL 18 containers (`ACE_RUN_PG_INTEGRATION=true` enforced in `tests/postgres/harness.ts`).
- **Immutable Forward-Only Migrations:** Never edit committed SQL migrations or snapshots under `apps/web/drizzle/` (`0000`, `0001`, `0002`). Evolve schemas strictly via `schema.ts` -> `npm run db:generate` -> review SQL -> `npm run db:check` (zero drift) -> guarded forward `npm run db:migrate`. Never use `db:push` in production, and never run DDL or auto-seeding from runtime API handlers.

---

## 4. Security, Privacy & Visibility Boundaries

- **Least Privilege & Server Enforcement:** Enforce role, class, and institution scoping strictly on the server (`canAmendPeriodRecord`, `canResolveCorrection`, `canManageClassTimetable`) rather than relying on UI hiding or client state.
- **Runtime Posture & Secrets:** Require strong >=32-char non-placeholder `AUTH_SESSION_SECRET`, PostgreSQL persistence, fail-closed `auth_rate_limits` (`503`), revocable `auth_sessions` (`token_digest` SHA-256 only), Same-Origin/Fetch-Metadata CSRF guards, `readBoundedJsonBody()` payload limits, and HTTPS `NEXT_PUBLIC_SOURCE_CODE_URL` in both `ACE_APP_ENV=preview` and `production`. Preserve `proxy.ts` per-request dynamic CSP nonces (avoid Partial Prerendering `cacheComponents` that emits non-nonced static scripts) and `Cache-Control: no-store`. Never weaken security controls for convenience.
- **Data Minimization & Zero Secret Leakage:** Never commit `.env*`, signing secrets, temporary passwords, raw cookies, client IPs, `.attendance-dev.json`, real student/staff data, or external URLs with embedded credentials. Keep server logs and Class Teacher audit feeds free of plaintext passwords, raw bearer tokens, and private `auth.*` audit noise.
- **Public vs. Private Isolation:** `internal/` (private product docs, roadmaps, audits) and `experiments/` must remain Gitignored and unreferenced by `apps/web/`, `tests/`, `scripts/`, `package.json`, `.github/`, or `docs/`. Public `npm run verify` must always pass cleanly even if neither folder is present.
- **Brand Assets & Licensing Integrity:** Regenerate SVG/raster assets solely from [`apps/web/src/lib/brand/logo-geometry.ts`](./apps/web/src/lib/brand/logo-geometry.ts) via `npm run brand:assets`. Retain `SPDX-FileCopyrightText: 2026 Neeraj M` and `SPDX-License-Identifier: AGPL-3.0-only` headers on new first-party source/script/test files, preserve [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) and [`licenses/third-party/`](./licenses/third-party/), and preserve `NEXT_PUBLIC_SOURCE_CODE_URL` disclosure compliance.

---

## 5. Testing & Contribution Standards

- Run `npm run verify` (`version:check`, `db:check`, `lint`, `typecheck`, `npm test`, `build`) cleanly before concluding code or documentation changes; run `npm run test:pg` against disposable PostgreSQL 18 when touching persistence, migrations, authorization, or rate limiting; perform browser/CSP checks whenever touching rendering, layouts, or CSP/proxy code.
- Report observed test counts, gaps, blockers, or unexecuted checks honestly—never claim unverified passes or suppress failures.
- Keep diffs focused, modular, and clean; update `docs/` and `CHANGELOG.md` (`## [Unreleased]`) for behavioral, API, schema, configuration, or governance changes.
- Contributors must review every AI-assisted change they submit and certify commit origin under [DCO 1.1](./DCO) (`git commit -s`).

---

## 6. Operational Boundaries (Hard Restrictions)

Repository instructions support engineering consistency—they never substitute for real OS, cloud, or database access controls. AI agents must **never** assume authorization to:

- Deploy or restart live production/preview web services.
- Modify production cloud infrastructure, DNS, domains, or managed database settings.
- Access private institutional datasets, student records, or production databases.
- Rotate, expose, or mint live production credentials or external service keys.
- Run destructive database operations (`DROP`, `TRUNCATE`, resets) on persistent/remote targets.
- Incur paid cloud, third-party API, or infrastructure charges (`₹0` budget constraint).
- Auto-increment versions, rewrite published Git history, commit, tag, or push/publish releases.
