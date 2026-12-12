# Testing & Verification

Automated tests use Node.js's built-in test runner (`node --test`) alongside ESLint, TypeScript type checking, SemVer synchronization verification, and the production Next.js build.

---

## 1. Test Organization

Test files reside in [`tests/`](../../tests/):

| File | Coverage Area |
|---|---|
| [`tests/brand-assets.test.ts`](../../tests/brand-assets.test.ts) | Equilateral vector math, SVG presence, PNG exact pixel dimensions, multi-res ICO header sizes, and brand doc existence |
| [`tests/db-env-guard.test.ts`](../../tests/db-env-guard.test.ts) | Pooled/unpooled PostgreSQL endpoint validation, `.neon` / live SQL identity parity checks, and dev vs. production DB operation guards |
| [`tests/db-migrations.test.ts`](../../tests/db-migrations.test.ts) | Baseline migration SQL purity (`UTC` default, 22 tables, 11 enums), `_journal.json`/snapshot checks, `drizzle-kit check`, zero-drift detection, `ACE_STORAGE_MODE=json` CLI rejection, and bounded readiness states |
| [`tests/postgres-lifecycle.integration.ts`](../../tests/postgres-lifecycle.integration.ts) | Disposable PostgreSQL integration lifecycle run in CI (`ACE_RUN_PG_INTEGRATION=true`): `db:migrate` idempotency, schema/hash checks, `503 -> 200` readiness transitions, `db:seed:demo`, `PgWorkspaceStore`, and unique index enforcement |
| [`tests/postgres/lifecycle-and-rbac.test.ts`](../../tests/postgres/lifecycle-and-rbac.test.ts) | Live PG 18 `0000` -> `0001` upgrade preservation, full roll-call/amendment/correction/snapshot lifecycle, password token rotation, and RBAC/IDOR guards (`npm run test:pg`) |
| [`tests/postgres/concurrency-and-failures.test.ts`](../../tests/postgres/concurrency-and-failures.test.ts) | Simultaneous session open races, idempotent sync retries, concurrent amendment/correction conflicts (`409`), multi-process `pg_advisory_lock` migration serialization, transaction rollback atomicity, and `503` DB outage containment |
| [`tests/postgres/importer-and-parity.test.ts`](../../tests/postgres/importer-and-parity.test.ts) | Non-demo timezone/threshold `ace-institution-v1` import verification, `Pacific/Honolulu` SQL `AT TIME ZONE` day/month boundary parity, duplicate institution rejection, and `JsonWorkspaceStore` vs. `PgWorkspaceStore` behavioral parity contracts |
| [`tests/postgres/security-hardening.test.ts`](../../tests/postgres/security-hardening.test.ts) | Distributed PostgreSQL login rate-limit concurrency/burst checks, fail-closed outages, persistent session revocation (logout, password change, deactivation, role/class change), cross-institution isolation, and interrupted `pg_advisory_lock` recovery (`npm run test:pg`) |
| [`tests/security-hardening.test.ts`](../../tests/security-hardening.test.ts) | `ACE_APP_ENV` vs `ACE_DB_ENV` separation, secret entropy validation, Argon2 parameter bounds, trusted proxy IP extraction, Same-Origin/Fetch-Metadata CSRF & bounded JSON checks, CSP/security headers, JSON revocation, CSV formula neutralization, and strict subject/CR RBAC |
| [`tests/metrics-and-rbac.test.ts`](../../tests/metrics-and-rbac.test.ts) | `computeAttendanceSummary`, health tiers, consecutive-class recovery math, calendar summaries, initials extraction, cumulative trends, CSV parsing, RBAC (`canAmendPeriodRecord`), Argon2id/`scrypt` round-trip, cookie verification |
| [`tests/profile-identity-auth.test.ts`](../../tests/profile-identity-auth.test.ts) | Class-prefixed roll formatting (`301_01`), institution short-name resolution, 3-state theme preference logic, password policy validation, rate limiter, `changePassword()` token rotation & pre-change session revocation |
| [`tests/release-versioning.test.ts`](../../tests/release-versioning.test.ts) | SemVer validation, `patch`/`minor`/`major` component resets, mismatch detection, dry-run guarantees, lockfile preservation, and repo baseline alignment |
| [`tests/schedule-resolver.test.ts`](../../tests/schedule-resolver.test.ts) | Configurable period resolution, holiday/swap/exception precedence, Class Teacher non-retroactive guards, student timeline break tiers, calendar year range bounds |
| [`tests/session-sync-lifecycle.test.ts`](../../tests/session-sync-lifecycle.test.ts) | Session lifecycle (`not_taken` -> `in_progress` -> `recorded` -> `locked`), offline queue user/institution isolation, optimistic overlay & ACK reconciliation, 24h TTL eviction, `401` expiry purge, and explicit discard cleanup |
| [`tests/timezone-remediation.test.ts`](../../tests/timezone-remediation.test.ts) | Strict IANA timezone validation, 6-timezone matrix (`Pacific/Honolulu`, `Asia/Kolkata`, `UTC`, `America/New_York`, `Asia/Kathmandu`, `Pacific/Auckland`), DST spring-forward/fall-back disambiguation, historical cutoff preservation, and non-retroactive edit checks |
| [`tests/source-license.test.ts`](../../tests/source-license.test.ts) | `NEXT_PUBLIC_SOURCE_CODE_URL` scheme/credential/template validation, official-production enforcement, manifest SPDX `license`, and `LICENSE`/`THIRD_PARTY_NOTICES.md` integrity |
| [`tests/trend-consistency.test.ts`](../../tests/trend-consistency.test.ts) | Portal vs. trend summary agreement, single-point trends, constant 100% trends, exclusion of provisional sessions, and HMR instance recreation resilience |
| [`tests/institution-onboarding.test.ts`](../../tests/institution-onboarding.test.ts) | `ace-institution-v1` dataset Zod & cross-reference validation, `ACE_STORAGE_MODE=json|postgres` production enforcement, no silent JSON fallback, multi-class isolation, and uninitialized DB safe JSON API errors |

---

## 2. Verification Commands

Use Node.js 24.7+ (native Argon2 is required by the security regression suite). Run from repository root:

```bash
# Run unit and service tests
npm test

# Run disposable local PostgreSQL integration, concurrency & parity suites (requires Docker/PG loopback + ACE_RUN_PG_INTEGRATION=true)
npm run test:pg

# Run full verification gate (the build fetches Google Fonts unless already cached) (version check + db:check + lint + typecheck + unit tests + prod build)
npm run verify

# Standalone lifecycle check (fresh migrated disposable database, before any seed)
node tests/postgres-lifecycle.integration.ts

# Run PostgreSQL scale benchmark (42 / 500 / 2,000 students, concurrency fan-out & EXPLAIN ANALYZE on disposable loopback PG)
npm run bench:pg -- --label=local --out=/tmp/ace-pg-bench.json
```

Individual checks:

```bash
npm run version:check
npm run db:check
npm run lint
npm run typecheck
npm test
npm run build
```

---

## 3. Guidelines for Writing New Tests

1. Use `node:test` and `node:assert/strict`. Do not add third-party test runners without explicit justification.
2. Tests importing TypeScript application modules directly use minimal local ESM loader hooks (`registerHooks`) where `@/` path aliases or `.json` imports are resolved under `apps/web/src/`.
3. Isolate temporary JSON store tests inside `fs.mkdtempSync(path.join(os.tmpdir(), ...))`, restore `globalThis.__attendanceJsonDevSlot` cleanly in a `finally` block, and clean up temp directories.
4. Keep tests free of fixed real-world clock assumptions when comparing against relative `buildDemoWorkspaceState()` dates (`getInstitutionalDateString(new Date(), timeZone)`).
5. Use only synthetic data in assertions and fixtures.

---

## 4. Known Test Coverage Gaps

- **Automated Playwright/CDP Browser Suite in Repository:** End-to-end interactive UI flows in a real browser are executed manually against synthetic `ACE Demo College` rather than committed as an automated Playwright suite inside `tests/`.
- **Full Next.js HTTP Server Round-Trip Suite in CI:** While domain/store PostgreSQL suites (`npm run test:pg` + `tests/postgres-lifecycle.integration.ts`) run automatically in CI and live `next start` + headless Chromium CSP/cookie/CSRF verification runs against local disposable PostgreSQL during hardening checks, end-to-end HTTP cookie/proxy round-trips are not yet spawned inside every `node --test` CI job by default.
