# Database & Persistence Architecture

ACE (**Adaptive Campus Ecosystem**) uses **PostgreSQL** (`16+`; Docker Compose and CI default to `postgres:18-alpine`) with **Drizzle ORM** (`drizzle-orm` `0.45.4`, `drizzle-kit` `0.31.11`, `postgres` driver `3.4.10`) as its relational datastore, alongside an explicitly selected local file-backed JSON mode (`JsonWorkspaceStore`) for zero-database UI development.

---

## 1. Persistence Mode Selection

| Condition | Backend Adapter | Storage Target | Notes |
|---|---|---|---|
| `ACE_STORAGE_MODE=postgres` | `PgWorkspaceStore` (`src/server/pg-store.ts`) | PostgreSQL database via `getDb()` (`src/db/index.ts`, pooled; configurable via `ACE_PG_POOL_MAX`, default `10` connections) | Requires explicit mode and `DATABASE_URL`; validates endpoint parity (`env-guard.ts`); loads scoped single-round-trip CTE slices and never falls back silently to JSON |
| `ACE_STORAGE_MODE=json` (development only) | `JsonWorkspaceStore` (`src/server/json-store.ts`) | `apps/web/.attendance-dev.json` + Node global HMR slot (`__attendanceJsonDevSlot`) | Uses synthetic `ACE Demo College` fixture (`demo-college.json`); strictly prohibited in production; disk writes skipped when `VERCEL=1` |

---

## 2. Core Entity-Relationship Diagram

Derived directly from [`apps/web/src/db/schema.ts`](../../apps/web/src/db/schema.ts):

```mermaid
erDiagram
    INSTITUTIONS ||--o{ USERS : "contains"
    INSTITUTIONS ||--o{ CLASSES : "organizes"
    INSTITUTIONS ||--o{ SUBJECTS : "defines"
    USERS ||--o{ ROLE_ASSIGNMENTS : "holds"
    USERS ||--o| STUDENTS : "profiles"
    CLASSES ||--o{ CLASS_ENROLLMENTS : "enrolls"
    STUDENTS ||--o{ CLASS_ENROLLMENTS : "assigned roll"
    CLASSES ||--o{ TIMETABLE_RULES : "schedules"
    SUBJECTS ||--o{ TIMETABLE_RULES : "taught in"
    CLASSES ||--o{ PERIOD_INSTANCES : "instantiates"
    PERIOD_INSTANCES ||--o| ATTENDANCE_SESSIONS : "opens"
    ATTENDANCE_SESSIONS ||--o{ ROSTER_SNAPSHOT_ENTRIES : "snapshots"
    PERIOD_INSTANCES ||--o{ ATTENDANCE_RECORDS : "records"
    STUDENTS ||--o{ ATTENDANCE_RECORDS : "marked for"
    ATTENDANCE_RECORDS ||--o{ ATTENDANCE_REVISIONS : "amends"
    ATTENDANCE_RECORDS ||--o{ CORRECTION_REQUESTS : "disputes"
```

---

## 3. PostgreSQL Schema Inventory

`apps/web/src/db/schema.ts` defines **11 enums** and **24 tables**, captured initially across [`apps/web/drizzle/0000_initial_schema.sql`](../../apps/web/drizzle/0000_initial_schema.sql) (`22` baseline tables, zero institution-specific defaults with neutral `'UTC'` timezone, zero seeded rows, zero credentials), [`apps/web/drizzle/0001_perf_and_integrity_indexes.sql`](../../apps/web/drizzle/0001_perf_and_integrity_indexes.sql) (**17** operational B-tree, expression `lower(...)`, and partial unique indexes including `uq_pending_correction_record_student`), and [`apps/web/drizzle/0002_security_sessions_and_rate_limits.sql`](../../apps/web/drizzle/0002_security_sessions_and_rate_limits.sql) (**2** security tables: `auth_sessions` and `auth_rate_limits`, bringing total public indexes to **58**).

### Enums (11)

- `user_status`: `active`, `invited`, `disabled`
- `role_type`: `student`, `teacher`, `class_teacher`, `substitute`, `cr`, `admin`
- `calendar_exception_type`: `holiday`, `half_day`, `swap`, `extra_session`, `time_shift`, `cancellation`
- `period_state`: `scheduled`, `collecting`, `review`, `finalized`, `cancelled`
- `session_status`: `collecting`, `review`, `finalized`, `cancelled`
- `academic_status`: `pending`, `present`, `absent`, `excused`, `late`
- `correction_status`: `pending`, `approved`, `rejected`
- Future capture-reserved enums: `device_platform`, `device_status`, `scan_attempt_state`, `evidence_category`

### Core Operational & Security Tables (20)

*(Includes 18 core academic/audit tables plus 2 authentication security tables added in migration `0002`)*

| Table | Primary Key & Constraints | Purpose |
|---|---|---|
| `auth_sessions` | `id` (`jti` UUID); `token_digest` indexed; FK -> `users`, `institutions`, optional `classes` | Server-revocable session tracking (`token_digest` SHA-256 only, `role_at_issue`, `class_id_at_issue`, `last_seen_at`, `revoked_at`, `revoke_reason`, `expires_at`) |
| `auth_rate_limits` | `bucket_key` (text PK); `updated_at` indexed | Atomic distributed rate-limit counters keyed by HMAC-SHA256 digests (`bucket_key`, `scope`, `attempt_count`, `window_start`, `blocked_until`) |
|---|---|---|
| `institutions` | `id` (UUID) | Tenant root, `code`, `name`, `short_name`, `timezone` (`'UTC'` SQL default; set via dataset), `active_policy_version`, `config_json` (thresholds & ID labels) |
| `users` | `id` (UUID); unique `(institution_id, login_identifier)` (`uq_users_institution_login`) | Auth identity, `display_name`, Argon2id/scrypt `password_hash`, `status` |
| `classes` | `id` (UUID); unique `(institution_id, code)` (`uq_classes_inst_code`) | Classroom/programme metadata (`code`, `display_code`, `name`, `department`, `program`, `semester_label`, `batch_label`, `class_teacher_user_id` FK -> `users.id`) |
| `role_assignments` | `id` (UUID); FK -> `institutions`, `users`, optional `classes` | Role bindings with `valid_from` / `valid_to` bounds |
| `students` | `id` (UUID); unique `(user_id)` (`uq_students_user`), `(institution_id, student_identifier)` (`uq_students_inst_identifier`) | Student code, `display_name`, `courses_selected_json`, `enrollment_status` |
| `class_enrollments` | `id` (UUID); partial unique `(class_id, roll_no)` & `(class_id, student_id)` where `effective_to IS NULL` | Effective-dated roll numbers and class membership |
| `subjects` | `id` (UUID); unique `(institution_id, code)` (`uq_subjects_inst_code`) | Course code, name, optional `short_label`, and `slot_group` (e.g., `CORE`, `MINOR`, `LAB`, `ELECTIVE`) |
| `subject_teacher_assignments` | `id` (UUID); FK -> `classes`, `subjects`, `users` | Co-faculty or primary faculty assignments per class/subject |
| `timetable_rules` | `id` (UUID); FK -> `classes`, `subjects`, `users` | Recurring weekly slots (`day_of_week` 1..7, `period_seq`, `HH:mm`, `effective_from`, `effective_to`, `version`) |
| `calendar_exceptions` | `id` (UUID); FK -> `institutions`, `classes`, `users` | Single-day holidays, swaps, extra sessions, time shifts, or cancellations |
| `period_instances` | `id` (UUID); unique `(class_id, academic_date, period_seq, subject_id)` (`uq_period_class_date_seq_sub`) | Concrete scheduled/exception hour instances |
| `attendance_sessions` | `id` (UUID); unique `(period_id)` (`uq_session_per_period`) | Session lifecycle (`status`, `version`, `teacher_edited`, `opened_at`, `verified_at`, `editable_until`, `finalized_at`, `applied_mutation_ids_json`) |
| `roster_snapshot_entries` | `id` (UUID); unique `(session_id, student_id)` (`uq_snapshot_session_student`) | Frozen `(student_id, roll_no, display_name)` captured at session open |
| `attendance_records` | `id` (UUID); unique `(period_id, student_id)` (`uq_record_period_student`) | Current per-student `academic_status`, `source`, `reviewer_user_id`, `revision` |
| `attendance_revisions` | `id` (UUID); FK -> `attendance_records`, `users` | Append-only amendment log (`previous_status`, `new_status`, `reason`, `version`) |
| `correction_requests` | `id` (UUID); FK -> `attendance_records`, `students`, `users` | Student attendance disputes and teacher resolution outcomes |
| `delegations` | `id` (UUID); FK -> `institutions`, `users`, `classes`, `period_instances` | Schema support for time-bounded teacher delegations *(no active API/UI flow yet)* |
| `audit_events` | `id` (UUID); FK -> `institutions`, `users` | Structured mutation trail (`operation`, `target_type`, `target_id`, `before_json`, `after_json`, `correlation_id`) |

### Schema-Reserved Tables (4)

`device_credentials`, `scan_attempts`, `observer_assignments`, and `capture_evidence` remain in `schema.ts` to preserve migration continuity; no active production route writes to them.

---

## 4. Schema Migration Architecture

```text
apps/web/src/db/schema.ts
          |
          v  (npm run db:generate)
apps/web/drizzle/*.sql + meta/*
          |
          v  (Code review & npm run db:check)
Verified version-controlled migrations
          |
          v  (npm run db:migrate — guarded + advisory-locked)
PostgreSQL (public.* + drizzle.__drizzle_migrations)
```

- **Version-Controlled Output:** Committed SQL migrations and Drizzle snapshots reside in [`apps/web/drizzle/`](../../apps/web/drizzle/).
- **Migration Tracking:** `src/db/migrate.ts` uses `drizzle-orm/postgres-js/migrator` (`drizzle.__drizzle_migrations`) and acquires PostgreSQL session advisory lock `734201911` (`pg_advisory_lock`) on the direct unpooled connection (`DATABASE_URL_UNPOOLED`) to serialize concurrent migration runs.
- **No Silent App Auto-Migration:** Runtime requests never execute DDL or `drizzle-kit push`; schema setup and dataset import/seeding are intentionally separate explicit operations.
- **Scoped Queries, Batching & Optimistic Concurrency:** Hot read endpoints fetch scoped state in single-round-trip PostgreSQL CTE queries (`jsonb_build_object`) excluding `password_hash` outside login/auth flows. Multi-row attendance sync/finalize writes update via `jsonb_to_recordset`, institutional dataset imports batch rows in deterministic `250`-row chunks (`pg-importer.ts`), `/api/v1/health/ready` executes a single query reusing the pooled client when URLs match, and concurrent mutations enforce optimistic `version`/`revision` and atomic `pending` guards (`23505` / `ConcurrentConflictError` mapped cleanly to HTTP `409`).

---

## 5. Standardized Database Commands

All commands work from repository root (forwarding cleanly to `apps/web/`):

| Command | Offline? | Responsibility & Guardrails |
|---|---|---|
| `npm run db:generate` | Yes | Generates new SQL migration & snapshot metadata from `src/db/schema.ts` (`-- --name=change_summary`). Never connects to or modifies any database. |
| `npm run db:check` | Yes | Validates `_journal.json`, `.sql` files, snapshot files, disallowed secrets/URIs, native `drizzle-kit check`, and temp-dir `schema.ts` drift without modifying working tree files. |
| `npm run db:migrate` | No | Applies pending committed migrations via `DATABASE_URL_UNPOOLED` (fallback `DATABASE_URL`). Rejects `ACE_STORAGE_MODE=json`, validates target parity (`env-guard.ts`), acquires `pg_advisory_lock`, and requires `ACE_ALLOW_PROD_MIGRATION=YES` in production. Supports `-- --dry-run`. |
| `npm run db:studio` | No | Launches Drizzle Studio database inspector against configured non-JSON target. |
| `npm run db:push` | No | **Experimental only** (`push.ts` -> `drizzle-kit push`). Strictly prohibited in production; rejects `ACE_STORAGE_MODE=json`; blocks remote targets unless `ACE_ALLOW_EXPERIMENTAL_PUSH=true`. Use `db:migrate` for standard workflows. |
| `npm run db:seed:demo` | No | Loads synthetic `ACE Demo College` data (`demo-college.json`). Prohibited when `ATTENDANCE_POC_MODE=false` or `ACE_DB_ENV=production`; remote dev targets require `ACE_ALLOW_DB_SEED=true`. Never runs migrations automatically. |
| `npm run db:validate:institution -- <file.json>` | Yes | Offline Zod & cross-reference validator for `ace-institution-v1` datasets. |
| `npm run db:import:institution -- <file.json>` | No | Atomic production importer (`ACE_DB_ENV=production` + `ACE_ALLOW_INSTITUTIONAL_IMPORT=YES`). Refuses dev DBs and non-empty institutions. |

---

## 6. Migration Integrity & Drift Verification Guarantees

### Immutability Rules
1. Once published or applied to any shared/production deployment, historical SQL files in `apps/web/drizzle/` and their `meta/` snapshots are **immutable**—introduce a new forward migration instead of editing past SQL.
2. Inspect every generated SQL file in full before committing, checking constraint names, lock impact, and any destructive statements (`DROP`, `ALTER ... TYPE`, `NOT NULL` additions on populated tables).

### What `npm run db:check` Guarantees vs. Does Not Guarantee

- **Guaranteed:**
  - `meta/_journal.json` indices are strictly sequential and `when` timestamps are strictly monotonic.
  - Every journal entry has both its non-empty `.sql` file and valid PostgreSQL `_snapshot.json` file, with zero orphaned `.sql` files on disk.
  - Committed SQL files contain no embedded connection URIs (`postgres://` / `postgresql://`), cloud project literals, or hardcoded demo passwords.
  - `drizzle-kit check` detects snapshot/journal collisions.
  - A read-only temp-directory `drizzle-kit generate` comparison confirms `apps/web/src/db/schema.ts` has **zero unrepresented Drizzle schema changes** relative to `apps/web/drizzle/`.
- **Not Guaranteed (Requires Live PostgreSQL Execution):**
  - `db:check` is offline and does **not** prove whether a remote PostgreSQL server has already applied the latest migrations (use `GET /api/v1/health/ready` or `npm run db:migrate`).
  - Does not detect manual out-of-band DDL executed directly via `psql` bypassing migrations.
  - Fresh database SQL execution and constraint runtime checks require running `db:migrate` against a disposable PostgreSQL server (executed automatically in CI via `.github/workflows/ci.yml`).

---

## 7. Future Production Migration Strategy (Expand-and-Contract)

1. Update `apps/web/src/db/schema.ts` during development.
2. Generate the next migration: `npm run db:generate -- --name=descriptive_change`.
3. Inspect the generated SQL manually before staging (`db:check`).
4. Verify from a clean disposable PostgreSQL instance (`db:migrate` + `db:seed:demo` + integration checks).
5. Apply to an authorized synthetic development database and run full verification.
6. Prepare a versioned ACE release (`CHANGELOG.md` + release gate).
7. Obtain explicit maintainer/institutional authorization (`ACE_ALLOW_PROD_MIGRATION=YES`).
8. Take and test a pre-migration database backup (`pg_dump` per [BACKUP_RESTORE.md](../deployment/BACKUP_RESTORE.md)).
9. Apply committed migrations (`db:migrate`) against `DATABASE_URL_UNPOOLED`.
10. Deploy the compatible application build.
11. Verify liveness (`GET /api/v1/health`) and readiness (`GET /api/v1/health/ready` -> `200 READY`).

### Rollbacks & Backward Compatibility Rules

- **Prefer Expand-and-Contract:** Add new nullable columns/tables first (`N`), deploy compatible code (`N+1`), backfill safely, and drop deprecated columns only in a later migration (`N+2`) after older app instances are retired.
- **App Rollback != Database Rollback:** Rolling back an application container reverts application code only; it does **not** undo applied DDL changes. Consecutive ACE releases sharing a migration window should tolerate new nullable fields cleanly.
- **No Automatic Down-Migrations:** ACE intentionally avoids auto-generated `DOWN` scripts that can silently truncate live institutional attendance records. Recover failed or breaking schema upgrades either through **forward corrective migrations** (`000N_fix_...sql`) or **restoring the verified pre-migration `pg_dump` backup** cleanly before redeploying the matching app version.

---

## 8. Environment Isolation & Target Validation (`src/db/env-guard.ts` & `src/db/storage-mode.ts`)

- `resolvePostgresCliTarget()` refuses `ACE_STORAGE_MODE=json` unconditionally for `db:migrate` and `db:push` and prefers `DATABASE_URL_UNPOOLED`.
- `verifyLiveDatabaseTarget()` enforces static authorization (`ACE_ALLOW_PROD_MIGRATION=YES` in prod migrations; prohibiting prod/unapproved remote `db:push`; prohibiting seeding in prod) **before** opening any TCP connection, then verifies `DATABASE_URL` vs `DATABASE_URL_UNPOOLED` parity, optional `ACE_EXPECTED_DB_ENDPOINT` / `ACE_EXPECTED_NEON_PROJECT_ID`, and live SQL `current_database()`. Standard self-hosted PostgreSQL servers where Neon GUCs (`neon.project_id`) are absent pass cleanly whenever Neon project guards are unset.
