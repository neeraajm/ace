<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/assets/ace-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="apps/web/public/assets/ace-lockup-black.svg" />
    <img src="apps/web/public/assets/ace-lockup-black.svg" alt="ACE — Adaptive Campus Ecosystem" width="320" />
  </picture>
</p>

<p align="center">
  <strong>Adaptive Campus Ecosystem</strong>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-111111.svg?style=flat-square" alt="License: AGPL-3.0-only" /></a>
  <a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Status-Pre--release%20(Target%20v0.1.0)-111111.svg?style=flat-square" alt="Status: Pre-release (Target v0.1.0)" /></a>
</p>

<p align="center">
  ACE is an open-source academic operations platform designed to adapt to institutional structures, simplify everyday classroom workflows, and provide a grounded foundation for more connected educational experiences.<br />
  <sub>ACE is currently under active development towards its first official release, <code>v0.1.0</code>. The public repository provides early access to the evolving codebase and does not constitute a stable software release or institutional production approval.</sub>
</p>

<p align="center">
  <a href="#why-ace-exists">Why ACE</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#current-features">Features</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#self-hosting-and-deployment">Deployment</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="#contributing-and-governance">Contributing</a>
</p>

---

**ACE (Adaptive Campus Ecosystem)** is an independent open-source software project founded and initially maintained by **Neeraj M** (`@neeraajm`). It is not owned, operated, or endorsed by any educational institution, vendor, or commercial organization.

---

## Screenshots

Captured directly from a running Next.js production build backed by disposable PostgreSQL 18 using the synthetic **`ACE Demo College` (`ADC`)** dataset (`2` classes, `42` students, `7` staff accounts, `10` subjects).

### Mobile Workflows (`Student Portal` & `1-Tap Roll Call`)

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/assets/screenshots/v0.1.0/student-home-dark.webp" alt="ACE Student Home in dark mode displaying overall attendance overview, subject threshold alerts, and bottom navigation" width="230" /><br />
      <sub><strong>Student Home</strong> (<code>/student</code>)</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/assets/screenshots/v0.1.0/student-calendar-dark.webp" alt="ACE Student Calendar displaying monthly color-coded attendance statuses, squircle legends, and selected day breakdown" width="230" /><br />
      <sub><strong>Calendar &amp; Day Breakdown</strong></sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/assets/screenshots/v0.1.0/teacher-attendance-grid-dark.webp" alt="ACE Teacher 6-column mobile roll number grid displaying compact header, interactive summary filter cards, and absentee toggles" width="230" /><br />
      <sub><strong>1-Tap Roll Grid</strong> (<code>/teach/session/[id]</code>)</sub>
    </td>
  </tr>
</table>

### Desktop Class Oversight (`Class Teacher Hub`)

<p align="center">
  <img src="docs/assets/screenshots/v0.1.0/class-teacher-overview-dark.webp" alt="ACE Class Teacher Hub desktop dashboard displaying navigation sidebar, four KPI summary cards, cross-teacher Today's Hour Monitor, and Today's Absentees tracker" width="840" />
</p>

View the complete gallery—including Light theme parity, Student Timetable timeline, Subject Comparison & Cumulative Trend charts, Profile settings, Teacher List view, Student Roster management, and Sign-In—in [docs/screenshots/README.md](./docs/screenshots/README.md).

---

## Why ACE Exists

Educational software too often digitizes paper friction instead of removing it. Faculty lose lecture time managing fragmented sheets, administrators lack consistent visibility across parallel electives, and students frequently wait until end-of-term summaries to learn where their attendance stands.

ACE starts from five straightforward principles:

- **Education over ceremony:** Reduce operational overhead inside real classrooms rather than adding management dashboards for their own sake.
- **Adaptable to institutions:** Model varied academic calendars, elective groups, naming conventions, and threshold policies instead of forcing colleges to reorganize around rigid software assumptions.
- **Complexity when needed. Simplicity by default.** Keep daily mobile interactions immediate while reserving administrative controls for dedicated workflows.
- **Institutional sovereignty:** Institutions can host their own deployment, operate their own PostgreSQL database, and inspect or adapt every line of code.
- **Open-source accessibility:** Software freedom remains available to small departments and institutions regardless of software licensing budgets.

---

## Current Features

Capabilities verified in the current pre-release codebase across its active routes and role scopes:

### Student Portal (`/student`)

- **Context-Aware Home View:** Live academic hour card with progress indicator, break intervals, after-hours/weekend status, today's scheduled hour tiles, overall attendance gauge against institutional targets, threshold alerts, and a compact current-month calendar preview.
- **Calendar & Daily Breakdown:** Month navigation, inline date-wheel jump picker (`2020` through current year), squircle status legends (`Present`, `Partial`, `Absent`, `Holiday`, `Pending`), hour-by-hour day details, and student correction request submissions.
- **Weekly Timetable Timeline:** Monday–Friday tab switcher displaying compact expandable hour cards in a vertical timeline with an optional break-interval toggle.
- **Statistics & Cumulative Trends:** Per-subject progress against target thresholds, subject comparison bar chart, and interactive cumulative attendance trend chart (`Overall` or per course).
- **Profile & Preferences:** Formatted class-scoped roll identity, copyable student identifier, Light / Dark / System theme selector, password change (revoking prior sessions), and About ACE metadata dialog.

### Teacher Roll Call (`/teach`, `/teach/session/[sessionId]`)

- **Scheduled Course View:** Date-selectable class list with active/upcoming indicators, lifecycle pills (`Not taken`, `In progress`, `Recorded`, `Locked`, `Cancelled`), and elective enrollment counts.
- **Default-Present 1-Tap Roll Grid & List View:** Opens scheduled periods provisionally marked `Present`, toggles exceptions with one tap on a 6-column mobile roll grid (`6` columns mobile up to `12` columns desktop) or searchable Student List view, and exposes `Present`, `Absent`, `Late`, and `Excused` actions via long-press or context menu.
- **Interactive Filtering & Sync Privacy:** Single-row summary cards (`Total`, `Present`, `Absent`, `Other`) act directly as filters; edits debounce into incremental `/api/v1` updates with local IndexedDB offline queueing scoped per user and institution (`24h` TTL), automatic pre-logout sync, explicit unsynced-change discard confirmation when offline, and automatic purge on `401` expiry or account switching.
- **Verification & Locking:** Official student statistics exclude unconfirmed draft sessions until explicitly confirmed by a faculty member; locked sessions transition cleanly to reason-tracked audit amendments.

### Class Teacher Hub (`/class-teacher`)

- **Class Oversight Dashboard:** Live class KPI cards (hours submitted, daily attendance, students below threshold, pending corrections), cross-teacher hour monitor, and daily absentee tracker.
- **Cross-Teacher Amendments:** Class Teachers can amend verified sessions across subjects in their assigned class with mandatory audit reasons stored as append-only revisions.
- **Non-Retroactive Timetable & Calendar Exceptions:** Effective-dated recurring weekly timetable updates that preserve historical finalized sessions, plus single-date exceptions (`holiday`, `half_day`, `swap`, `extra_session`, `time_shift`, `cancellation`).
- **Roster & CSV Workflows:** Add/edit/deactivate enrolled students, validate and commit bulk CSV imports (`roll_no,student_code,display_name`), resolve student correction requests, and export sanitized Student, Session, and Audit CSV reports.

*(Note: `admin` users currently access institution-wide class APIs and teacher/class-teacher views; no dedicated `/admin` UI console exists in the current baseline. See [AUTHORIZATION.md](./docs/architecture/AUTHORIZATION.md).)*

### Institutional Adaptability

- Configurable institutional identity (`name`, `shortName`), canonical IANA `timezone` governing live schedules, calendar bounds, enrollment dates, and daily edit lock deadlines across DST boundaries, required attendance & warning margins, academic year label, student identifier labels, multi-class separation, and elective course enrollment scoping.
- Dedicated `ace-institution-v1` offline schema validator (`db:validate:institution`) and transactional PostgreSQL importer (`db:import:institution`) isolated from synthetic `ACE Demo College` demo fixtures (`db:seed:demo`).

---

## Quick Start

### Prerequisites

- **Node.js** `24.7+` (CI uses Node 24; also verified on `v25.8.1`) and **npm**
- **Optional:** **Docker** and **PostgreSQL `16+`** (root [`docker-compose.yml`](./docker-compose.yml) runs `postgres:18-alpine`; set `ACE_STORAGE_MODE=json` for synthetic JSON development)

### 1. Clone & Install

```bash
git clone https://github.com/neeraajm/ace.git
cd ace
npm --prefix apps/web ci
cp apps/web/.env.example apps/web/.env.local
```

### 2. Choose Persistence Mode

#### Option A — Zero-Database Local Development (`ACE_STORAGE_MODE=json`)

`apps/web/.env.example` defaults to `ACE_STORAGE_MODE=json` and seeds `apps/web/.attendance-dev.json` automatically with the synthetic **`ACE Demo College`** dataset (`42` students, `7` staff):

```bash
npm run dev
```

Open `http://localhost:3000` (and `/login` in development mode for synthetic quick-access helpers).

#### Option B — Local PostgreSQL 18 Development (`ACE_STORAGE_MODE=postgres`)

Start local PostgreSQL using [`docker-compose.yml`](./docker-compose.yml) (or see [GETTING_STARTED.md](./docs/development/GETTING_STARTED.md) for a plain `docker run` alternative):

```bash
docker compose up -d
```

Apply reviewed SQL migrations and seed synthetic **`ACE Demo College`** fixtures (always explicit manual steps):

```bash
ACE_STORAGE_MODE=postgres \
DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
DATABASE_URL_UNPOOLED="postgresql://attendance:attendance@localhost:5432/attendance" \
npm run db:migrate

ACE_STORAGE_MODE=postgres \
DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
npm run db:seed:demo
```

Set `ACE_STORAGE_MODE=postgres` and `DATABASE_URL` in `apps/web/.env.local`, then start the server:

```bash
npm run dev
```

For full configuration options, onboarding real institutional datasets securely, and disposable PostgreSQL integration tests (`npm run test:pg`), see [docs/development/GETTING_STARTED.md](./docs/development/GETTING_STARTED.md) and [docs/deployment/INSTITUTIONAL_ONBOARDING.md](./docs/deployment/INSTITUTIONAL_ONBOARDING.md). Do **not** import real student records until production security settings, TLS, and strong session secrets are verified.

<details>
<summary>Verified Repository Commands</summary>

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js development server (`0.0.0.0:3000`) |
| `npm run verify` | Run `version:check`, `db:check`, `lint`, `typecheck`, `npm test`, and `build` |
| `npm test` | Run repository unit, schema, brand, security, and version suites (`node --test`) |
| `npm run test:pg` | Run disposable loopback PostgreSQL integration & concurrency tests (`ACE_RUN_PG_INTEGRATION=true`) |
| `npm run bench:pg` | Run synthetic PostgreSQL query & concurrency benchmarks (`42`/`500`/`2,000` students) on local test PG |
| `npm run db:check` | Offline migration hash, `drizzle-kit check`, and schema drift verification |
| `npm run db:generate` | Generate a new SQL migration from `apps/web/src/db/schema.ts` |
| `npm run db:migrate` | Apply version-controlled SQL migrations with environment guards & advisory locking |
| `npm run db:seed:demo` | Seed synthetic `ACE Demo College` data into non-production PostgreSQL |
| `npm run db:validate:institution -- <file.json>` | Validate an external `ace-institution-v1` dataset offline |
| `npm run version:check` | Verify synchronized `0.1.0` SemVer target metadata across workspace manifests and lockfile |

</details>

---

## Architecture & Tech Stack

ACE is organized as a **feature-oriented modular monolith** inside `apps/web/`:

```text
├── apps/web/                   # Next.js 16 App Router PWA & /api/v1 handlers (@ace/web)
│   ├── drizzle/                # Immutable forward SQL migrations (0000–0002) & snapshots
│   ├── public/assets/          # Canonical monochrome SVG/PNG/maskable ACE brand assets
│   └── src/
│       ├── app/                # Pages, PWA metadata routes & thin /api/v1 route handlers
│       ├── components/         # Shared brand (AceLogo, BrandMark, SourceLicenseNotice), shell & UI
│       ├── features/           # Domain modules (academics, attendance, auth, profile, timetable)
│       ├── db/                 # Drizzle schema, guarded migration/drift/readiness tools & importer
│       ├── server/             # AttendanceService, PgWorkspaceStore, JsonWorkspaceStore & fixtures
│       └── lib/                # Shared pure utilities (institutional time, brand geometry, security headers, theme & source disclosure)
├── docs/                       # Architecture, dev, deployment, legal, user guides & public gallery
├── licenses/third-party/       # Preserved third-party license texts (OFL-1.1, Apache-2.0, LGPL-3.0, CC-BY-4.0)
├── scripts/                    # Brand asset generator & SemVer version management scripts
├── tests/                      # Automated unit tests, migration checks & PG integration/benchmark suites
└── docker-compose.yml          # Local PostgreSQL 18 container definition
```

### Principal Stack (Declared / Verified)

- **Required Application Stack:** Next.js `16.4.5` (App Router, Turbopack), React `19.3.0`, TypeScript `^5`, Tailwind CSS `^4`, Drizzle ORM `^0.45.4`, `postgres` (`postgres.js` `^3.4.5`), `zod` `^4.6.7`, `lucide-react` `^1.70.0`, `sonner` `^2.0.8`, PostgreSQL `16+` (`postgres:18-alpine` default in Compose & CI), PWA manifest/icons, and `Zalando Sans Expanded` typography (`next/font/google`).
- **Optional Provider Tooling:** `@neon/config` and `@neon/env` support optional managed PostgreSQL linking, and serverless Vercel environment hints (`VERCEL=1`) are supported cleanly—neither Neon nor Vercel is required; standard self-hosted PostgreSQL works with any `DATABASE_URL`.
- **Schema Future-Proofing Note:** Database schema enums reserve baseline placeholders for potential future capture modules, while active pre-release workflows focus exclusively on web roll call, timetable oversight, and the Student Portal.

Read [docs/architecture/OVERVIEW.md](./docs/architecture/OVERVIEW.md), [docs/architecture/DATABASE.md](./docs/architecture/DATABASE.md), and [docs/development/TESTING.md](./docs/development/TESTING.md) (including reproducible local synthetic PG benchmarking details) for technical depth.

---

## Self-Hosting and Deployment

ACE is built so each institution can deploy and govern its own independent application instance and PostgreSQL database:

- Operate on self-hosted Node.js + Linux servers behind TLS reverse proxies ([SELF_HOSTING.md](./docs/deployment/SELF_HOSTING.md)) or compatible cloud Node/PostgreSQL hosts ([CLOUD_HOSTING.md](./docs/deployment/CLOUD_HOSTING.md)).
- Supply institution-scoped schedules, attendance targets, timezones, and user rosters cleanly via [`INSTITUTIONAL_ONBOARDING.md`](./docs/deployment/INSTITUTIONAL_ONBOARDING.md) (`db:import:institution`).
- Apply reviewed PostgreSQL schema updates explicitly (`db:migrate`) under your own release and backup cadence ([BACKUP_RESTORE.md](./docs/deployment/BACKUP_RESTORE.md)).
- Configure `NEXT_PUBLIC_SOURCE_CODE_URL` in public builds so deployers satisfy GNU AGPL v3.0 Section 13 Corresponding Source availability cleanly.

ACE does **not** operate a hosted multi-tenant SaaS service today. See [docs/deployment/OVERVIEW.md](./docs/deployment/OVERVIEW.md).

---

## Project Status & Future Vision

**Development Status (Active Pre-Release Towards `v0.1.0`):** ACE is currently under active development towards its first official release, `v0.1.0`. The public repository provides early access to the evolving codebase and does **not** constitute a stable software release or institutional production approval. Core classroom attendance roll call, Class Teacher oversight, Student Portal tracking, and PostgreSQL hardening/migrations are implemented and verified against unit and local PG integration suites. Interfaces, schemas, and workflows remain subject to change ahead of `v0.1.0`, and any hosted early-access deployment must point `NEXT_PUBLIC_SOURCE_CODE_URL` to its exact corresponding source commit rather than a nonexistent `v0.1.0` release tag.

**Exploratory Future Directions *(Not Yet Implemented / No Release Dates Guaranteed)*:** Over time, ACE aims to grow modularly around broader campus workflows such as:

- Academic messaging & announcements
- **Stacks** (structured coursework & project submissions)
- Assignment management & workload coordination
- Learning resources & references
- Parent Portal read views
- Broader departmental administration & multi-campus support

---

## Contributing and Governance

ACE is structured as an independent open-source project currently operating under **Phase I founder-led governance** by **Neeraj M (`@neeraajm`)**, with an explicit foundational commitment to transition cleanly into independent community stewardship as trusted contributors emerge (with zero permanent founder vetoes or reserved seats after transition; no steering council exists yet).

- **Ways to Contribute:** Bug reports, accessibility & mobile UX feedback, educator/student workflow insights, documentation improvements, tests, security review, translations, and code pull requests are all welcomed.
- **Origin & AI Policy:** Contributors retain copyright (no CLA) and sign off every commit under the **Developer Certificate of Origin v1.1** (`git commit -s` — see [DCO](./DCO)). Responsible AI assistance is permitted with full human review accountability, strict protection of confidential data, and clear PR disclosure.

| Topic | Reference |
|---|---|
| Governance, Roles & Transition Path | [GOVERNANCE.md](./GOVERNANCE.md) |
| Current Human Maintainer | [MAINTAINERS.md](./MAINTAINERS.md) |
| Development Workflow, DCO 1.1 & AI Policy | [CONTRIBUTING.md](./CONTRIBUTING.md) & [DCO](./DCO) |
| Community Discussions, Support & Contact | [GitHub Discussions](https://github.com/neeraajm/ace/discussions) · [SUPPORT.md](./SUPPORT.md) · [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com) |
| Community Standards & Conduct Reporting | [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) |
| Canonical AI Coding Instructions | [AGENTS.md](./AGENTS.md) (referenced by [CLAUDE.md](./CLAUDE.md)) |

---

## Security & Privacy

Verified technical safeguards in the current pre-release codebase include server-enforced role/class scoping, Argon2id/`scrypt` password hashing, revocable SHA-256 `auth_sessions`, atomic PostgreSQL `auth_rate_limits` (`503` fail-closed in `preview`/`production`), Next.js `proxy.ts` per-request nonce CSP and Same-Origin/Fetch-Metadata CSRF protection, explicit `ACE_APP_ENV` / `ACE_DB_ENV` / `ACE_STORAGE_MODE` separation, immutable forward-only Drizzle SQL migrations, and CSV formula neutralization.

Because ACE is currently in pre-release development towards `v0.1.0` with no formal third-party audit or regulatory certification, institutions must perform their own security, TLS, proxy, and privacy review before processing real student records. **Never open public issues for suspected security flaws**—report confidentially via [GitHub Private Vulnerability Reporting](https://github.com/neeraajm/ace/security/advisories/new) ([SECURITY.md](./SECURITY.md)), and review [PRIVACY.md](./PRIVACY.md). For Code of Conduct concerns or general project inquiries, contact **ACE** at [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com).

---

## Documentation

Browse the complete documentation hub in [docs/README.md](./docs/README.md):

- **Architecture:** [Overview](./docs/architecture/OVERVIEW.md) · [Database](./docs/architecture/DATABASE.md) · [REST API](./docs/architecture/API.md) · [Authentication](./docs/architecture/AUTHENTICATION.md) · [Authorization](./docs/architecture/AUTHORIZATION.md)
- **Development:** [Getting Started](./docs/development/GETTING_STARTED.md) · [Configuration](./docs/development/CONFIGURATION.md) · [Testing](./docs/development/TESTING.md) · [Coding Standards](./docs/development/CODING_STANDARDS.md) · [Versioning](./docs/development/VERSIONING.md) · [Releasing](./docs/development/RELEASING.md)
- **Deployment:** [Overview](./docs/deployment/OVERVIEW.md) · [Institutional Onboarding](./docs/deployment/INSTITUTIONAL_ONBOARDING.md) · [Self-Hosting](./docs/deployment/SELF_HOSTING.md) · [Cloud Hosting](./docs/deployment/CLOUD_HOSTING.md) · [Backup & Restore](./docs/deployment/BACKUP_RESTORE.md) · [Troubleshooting](./docs/deployment/TROUBLESHOOTING.md)
- **User Guides:** [Student Guide](./docs/guides/STUDENT_GUIDE.md) · [Teacher Guide](./docs/guides/TEACHER_GUIDE.md) · [Class Teacher Guide](./docs/guides/CLASS_TEACHER_GUIDE.md)
- **Design & Gallery:** [Design System](./docs/design/DESIGN_SYSTEM.md) · [Brand Assets](./docs/design/BRAND_ASSETS.md) · [Accessibility](./docs/design/ACCESSIBILITY.md) · [Screenshot Gallery](./docs/screenshots/README.md)
- **Help & Releases:** [Support](./SUPPORT.md) · [Changelog](./CHANGELOG.md)

---

## License & Attribution

**ACE (Adaptive Campus Ecosystem)** is free and open-source software copyrighted by **Neeraj M** and licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**. Commercial use and independent hosting are permitted cleanly under the license terms, including Corresponding Source parity under Section 13.

- **License Text:** [LICENSE](./LICENSE)
- **Plain-Language Guide:** [docs/legal/LICENSING.md](./docs/legal/LICENSING.md)
- **Third-Party Software & Fonts:** [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) & [`licenses/third-party/`](./licenses/third-party/) *(includes `Zalando Sans Expanded` under `OFL-1.1` and open-source dependency attributions)*
