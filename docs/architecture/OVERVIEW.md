# System Architecture Overview

ACE (**Adaptive Campus Ecosystem**) is structured as a **feature-oriented modular monolith** inside [`apps/web/`](../../apps/web/). A single Next.js 16 (App Router) codebase serves the responsive Progressive Web App frontend alongside `/api/v1` Route Handlers backed by PostgreSQL via Drizzle ORM or an explicitly selected zero-database local JSON workspace during development.

---

## 1. High-Level Request Lifecycle

```mermaid
flowchart LR
    UI["Student, Teacher & Class Teacher UI<br/>(Mobile Safari / Chrome / Desktop PWA)"] -->|"HTTPS JSON + att_session Cookie"| API["Next.js App Router API<br/>(apps/web/src/app/api/v1/)"]
    API -->|"HMAC Verification & pwTag Check"| Auth["request-auth & rate-limit<br/>(features/auth/server/)"]
    Auth -->|"Zod Validated Input"| Svc["AttendanceService<br/>(server/attendance-service.ts)"]
    Svc -->|"Domain & Schedule Rules"| Feat["Feature Modules<br/>(attendance, timetable, academics)"]
    Svc -->|"ACE_STORAGE_MODE=postgres (or Prod)"| PG["PostgreSQL + Drizzle ORM<br/>(server/pg-store.ts & db/)"]
    Svc -->|"ACE_STORAGE_MODE=json (Dev Only)"| JSON["Local JSON Store<br/>(server/json-store.ts)"]
```

1. **Proxy & Security Controls (`src/proxy.ts`):** Every `/api/v1/*` mutation enforces `verifySameOriginMutationRequest()` (rejecting `Sec-Fetch-Site: cross-site`, untrusted `Origin`/`Referer`, subdomain `same-site` cross-origin calls, and non-JSON `Content-Type` with `403`/`415`). Dynamic HTML routes receive per-request cryptographic CSP nonces (`script-src 'self' 'nonce-...' 'strict-dynamic'`, `frame-ancestors 'none'`, `object-src 'none'`, `style-src 'self' 'unsafe-inline'` for React dynamic geometry styles), security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, HTTPS HSTS), and `Cache-Control: no-store` on authenticated/API responses.
2. **Client UI Requests:** Client views (`src/app/{login,student,teach,class-teacher}/page.tsx`) authenticate against `/api/v1/auth/login` and send subsequent API requests with the HTTP-only, server-tracked `att_session` cookie.
3. **Route Handlers (`src/app/api/v1/`):** Handlers stay thin: they enforce `readBoundedJsonBody()` byte caps (`413` on oversized payloads), authenticate via `getAuthenticatedUser()`, parse/validate payloads with `zod`, invoke `getAttendanceService()`, wrap unexpected errors via `toSafeApiErrorResponse()`, and return structured JSON status codes (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `413`, `415`, `422`, `429`, `503`).
4. **Domain & Orchestration (`AttendanceService`):** `getAttendanceService()` instantiates a fresh `AttendanceService` per call so Next.js Hot Module Replacement (HMR) never traps stale business methods on a singleton. No global entity cache exists in PostgreSQL mode.
5. **Domain Calculation Modules (`features/*`):** Pure TypeScript modules compute institutional schedules (`features/timetable/schedule-resolver.ts`), attendance percentages and cumulative trends (`features/attendance/metrics.ts`), session lifecycle states (`features/attendance/session-lifecycle.ts`), optimistic mutation batching (`features/attendance/sync-math.ts`), and class-scoped roll formatting (`features/academics/identity.ts`).
6. **Persistence Adapters (`server/*`):** Based explicitly on `resolveStorageMode()` (`ACE_STORAGE_MODE=postgres|json`, rejecting `json` in `preview` and `production` and never falling back silently if PostgreSQL fails), `AttendanceService` delegates to `PgWorkspaceStore` (scoped single-round-trip PostgreSQL CTE queries via Drizzle + Postgres.js, `jsonb_to_recordset` batch updates, and optimistic conflict detection mapped to `409`) or `JsonWorkspaceStore` (atomic temp-file writes to `.attendance-dev.json`).

---

## 2. Source Tree & Layer Boundaries (`apps/web/src/`)

| Layer | Path | Responsibility |
|---|---|---|
| **Routing & API Handlers** | `src/app/` | Next.js App Router pages, root layout, manifest/icon routes, and `/api/v1/*` handlers |
| **Shared UI Primitives** | `src/components/` | Cross-feature UI: `brand/` (`BrandMark`, `InitialsAvatar`), `layout/` (`AppShell`, `ThemeProvider`), `ui/` (`StatusPill`) |
| **Feature Slices** | `src/features/` | Domain rules, feature DTO types, client hooks, and feature components grouped under `academics/`, `attendance/`, `auth/`, `profile/`, and `timetable/` |
| **Database Infrastructure** | `src/db/` | Drizzle client (`index.ts`), PostgreSQL schema (`schema.ts`), migration integrity/drift/runner/push tooling (`migrations.ts`, `check-migrations.ts`, `migrate.ts`, `push.ts`), readiness probe (`readiness.ts`), target/storage guards (`env-guard.ts`, `storage-mode.ts`), synthetic seed (`seed.ts`), and dataset importer (`import-institution.ts`) |
| **Server Persistence** | `src/server/` | `AttendanceService`, `PgWorkspaceStore`, `JsonWorkspaceStore`, internal storage types, and seed fixtures |
| **Shared Utilities** | `src/lib/` | Framework-independent helpers (`time/institutional-time.ts`, `brand/logo-geometry.ts`, `theme-preference.ts`) |

### Client vs. Server Boundary Enforcement

- Client-safe data transfer types live inside feature modules (`src/features/auth/types.ts`, `src/features/academics/types.ts`, `src/features/attendance/types.ts`, `src/features/timetable/types.ts`). Server-only storage structures (`StoredUser`, `AttendanceWorkspaceState`) stay isolated inside `src/server/types.ts`.
- [`apps/web/eslint.config.mjs`](../../apps/web/eslint.config.mjs) configures `no-restricted-imports` for client directories (`src/components/**`, `src/features/**/components/**`, `src/features/**/client/**`, `src/app/**/page.tsx`, `src/app/layout.tsx`) to reject any import from `@/server/*`, `@/db/*`, or `@/features/*/server/*` during `npm run lint`.

---

## 3. Core Integrity Guarantees

1. **Institutional IANA Timezone Resolution (`institutions.timezone`):** Academic dates (`YYYY-MM-DD`), month defaults, local hour windows (`HH:mm`), student rollover clocks, and default end-of-day edit lock deadlines resolve in each institution's configured canonical IANA timezone (`src/lib/time/institutional-time.ts` + PostgreSQL `AT TIME ZONE`), across DST transitions, while revision and session timestamps record UTC instants and historical stored `editableUntilIso` deadlines remain immutable.
2. **Non-Retroactive Timetable Versioning:** Updating a weekly timetable slot sets `effective_to = effectiveFrom - 1 day` on overlapping active rules and inserts a new rule version. Edits cannot target dates before today in the institution's IANA timezone or dates that already have finalized attendance sessions (`validateNonRetroactiveEdit()`).
3. **Immutable Roster Snapshots:** Opening an hour locks active `class_enrollments` for that subject into `roster_snapshot_entries` (`snapshot`), ensuring later student transfers, deactivations, or roll-number changes never mutate past session denominators.
4. **Provisional Draft vs. Verified Attendance:** Opening a period initializes active students provisionally as `present` (`status = "collecting"`, `verifiedAtIso = null`). Unverified sessions display live during roll call but are excluded from official student attendance totals, calendar summaries, and trend charts (`isSessionOfficiallyCounted()`). Teachers must click **Confirm Attendance** / **Confirm All Present** (or finalize) to verify records.
5. **Immutable Audit & Revision History:** Changes after session verification (via amendments or approved student correction requests) append `attendance_revisions` rows storing `previousStatus`, `newStatus`, `actorUserId`, `reason`, and record revision, plus an `audit_events` entry.

---

## 4. Deployment Topology

In production configuration (`ATTENDANCE_POC_MODE=false` and `DATABASE_URL` configured):

- **Web Tier:** Next.js `16.4.5` running Node.js App Router SSR/API routes (`next start` on Node.js or serverless Next.js hosting with `apps/web` as root).
- **Database Tier:** PostgreSQL 16+ (`docker-compose.yml` and CI default to `postgres:18-alpine`, or managed PostgreSQL such as Neon).
- **Offline Client Buffering:** Teacher roll-call edits queue locally in IndexedDB (`ace_attendance_offline_v1`, scoped by `userId` and `institutionId` with a 24h maximum TTL) and flush idempotently (`mutationId` deduplication). Signing out attempts online sync when reachable, prompts explicitly when offline edits would be discarded (**Stay Signed In** / **Retry Sync** / **Discard & Sign Out**), purges unrecoverable queues on `401` expiry/revocation, and scrubs foreign-user entries on sign-in.
- **Retained Compatibility Identifiers:** During the evolution from earlier Attendance prototypes to *ACE*, internal API paths and technical identifiers (`AttendanceService`, `.attendance-dev.json`, `__attendanceJsonDevSlot`, `att_session`, `attendance-theme`, `/api/v1/me/attendance`, and PostgreSQL `attendance_*` tables) remain intentionally consistent to preserve migration continuity.
