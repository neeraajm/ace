# Troubleshooting

This guide documents verified causes and resolutions for common setup, build, database, and runtime errors in **ACE**.

---

## 1. `brand:assets` Fails Saying `Zalando Sans Expanded` `.woff2` Not Found

**Symptom:** Running `npm run brand:assets` fails in `scripts/outline-wordmark.py` with `FileNotFoundError: Unable to locate local Zalando Sans Expanded font asset in apps/web/.next/**/static/media/*.woff2`.

**Cause:** Next.js downloads and caches Google Font `.woff2` assets into `apps/web/.next/` during build/dev compilation.

**Resolution:** Build the web application first, then regenerate assets:

```bash
npm run build
npm run brand:assets
```

---

## 2. TypeScript Fails on Missing `.next/types` After Cleaning `.next`

**Symptom:** Running raw `tsc` errors on `.next/types/**/*.ts` imports.

**Resolution:** Always run via the workspace script which executes `next typegen` first:

```bash
npm run typecheck
```

---

## 3. Production Startup Fails with Missing `AUTH_SESSION_SECRET`

**Symptom:** Server throws `AUTH_SESSION_SECRET must be set in production mode`.

**Cause:** `NODE_ENV=production` and `ATTENDANCE_POC_MODE=false` enforce a configured secret >= 16 characters.

**Resolution:** Provide a strong random secret (>= 32 bytes):

```bash
export AUTH_SESSION_SECRET="$(openssl rand -hex 32)"
```

---

## 4. `POST /api/v1/auth/change-password` Returns HTTP `429`

**Cause:** In-memory sliding-window limiters block more than `8` attempts per 15 minutes per user ID or `20` attempts per 15 minutes per IP.

**Resolution:** Wait until the `Retry-After` interval expires before retrying.

---

## 5. Attendance Records Missing on Student Portal After Teacher Opened Hour

**Cause:** Opening a period only initializes provisional defaults (`status = "collecting"`, `verifiedAtIso = null`). Unverified sessions intentionally appear as `Awaiting roll call` / pending and do **not** alter official percentages or trend charts.

**Resolution:** In `/teach/session/[sessionId]`, click **Confirm All Present** or **Confirm Attendance** to record verified attendance (`status = "finalized"`).

---

## 6. Version Check (`npm run version:check`) Fails

**Cause:** `package.json`, `apps/web/package.json`, and `apps/web/package-lock.json` report mismatched `version` strings.

**Resolution:** Align versions intentionally across manifests (`scripts/release/bump-version.mjs` or updating the skewed manifest back to the canonical root `package.json` version) and verify with `npm run version:check`.

---

## 7. Local PostgreSQL Seed Fails or Connection Refused (`5432`)

**Cause:** Docker PostgreSQL container is stopped or `DATABASE_URL` points to an uninitialized schema.

**Resolution:**

```bash
docker compose up -d postgres
ACE_STORAGE_MODE=postgres \
  DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
  DATABASE_URL_UNPOOLED="postgresql://attendance:attendance@localhost:5432/attendance" \
  npm run db:migrate
ACE_STORAGE_MODE=postgres \
  DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
  npm run db:seed:demo
```

---

## 8. `/login` or `/api/v1/health/ready` Reports Unavailable / Uninitialized Database (`503`)

**Cause:** `ACE_STORAGE_MODE=postgres` is active against an unreachable PostgreSQL server, an empty un-migrated schema (`DATABASE_UNINITIALIZED` / `MIGRATIONS_PENDING`), or a migrated database with zero institution records (`DATASET_UNINITIALIZED`), and ACE refuses to silently fall back to `.attendance-dev.json`.

**Resolution:**
- For zero-database local UI work, set `ACE_STORAGE_MODE=json` in `apps/web/.env.local`.
- For PostgreSQL development work, apply migrations (`npm run db:migrate`) and load synthetic demo data (`npm run db:seed:demo`), or onboard real records via `npm run db:import:institution` in production.

---

## 9. Common Migration Guardrail Errors (`db:migrate` / `db:check` / `db:push`)

- **`Refusing PostgreSQL CLI operation while ACE_STORAGE_MODE=json`:** `apps/web/.env.local` (or shell env) has `ACE_STORAGE_MODE=json`. Override explicitly with `ACE_STORAGE_MODE=postgres` alongside `DATABASE_URL_UNPOOLED` / `DATABASE_URL`.
- **`DATABASE_URL endpoint (...) does not match DATABASE_URL_UNPOOLED endpoint (...)`:** Direct and pooled URLs point at different servers or databases; supply matching credentials for the same target database.
- **`Production database migrations require explicit maintainer approval (ACE_ALLOW_PROD_MIGRATION=YES)`:** Set `ACE_ALLOW_PROD_MIGRATION=YES` intentionally only after taking a backup and reviewing pending SQL in `apps/web/drizzle/`.
- **`Refusing experimental schema push against a remote PostgreSQL target` / `Prohibited operation`:** Direct `db:push` is blocked in production and blocked on remote targets unless `ACE_ALLOW_EXPERIMENTAL_PUSH=true` is explicitly set for disposable dev experimentation.
- **`Schema drift detected` in `npm run db:check`:** `apps/web/src/db/schema.ts` has changes not yet captured in `apps/web/drizzle/`. Run `npm run db:generate -- --name=<change>` and review the SQL before committing.
