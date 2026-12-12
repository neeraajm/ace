# Cloud Hosting Compatibility Guide

ACE's runtime architecture (`Next.js 16` + `PostgreSQL` via `postgres` driver) is compatible with managed Next.js hosting and serverless PostgreSQL providers.

> **Verification Status Notice:** Candidate providers described below (such as Vercel + Neon) reflect architectural compatibility and environment-variable behavior (`VERCEL=1` checks in `JsonWorkspaceStore`, TLS `DATABASE_URL`), **not** pre-provisioned hosted infrastructure or guaranteed provider free-tier availability/pricing. Administrators must evaluate provider quotas, terms, and institutional data residency policies independently.

---

## 1. Database Candidate: Managed PostgreSQL (e.g., Neon)

Use strictly separate database projects or isolated environments for development vs. production deployment—never point local development processes at a production database or copy production user records into development.

1. Provision a PostgreSQL 16+ production database with TLS enabled (`?sslmode=require`).
2. From a trusted workstation (using production credentials supplied transiently—never stored in `.env.local`), apply committed migrations using the direct/unpooled connection (`DATABASE_URL_UNPOOLED`) cleanly:
   ```bash
   npm --prefix apps/web ci
   # Production schema changes require reviewed SQL migrations (db:migrate) and explicit approval
   ACE_STORAGE_MODE=postgres \
   DATABASE_URL="postgresql://USER:PASS@HOST-POOLER/DB?sslmode=require" \
   DATABASE_URL_UNPOOLED="postgresql://USER:PASS@HOST/DB?sslmode=require" \
   ACE_DB_ENV=production \
   ACE_ALLOW_PROD_MIGRATION=YES \
   npm run db:migrate
   ```
3. Onboard institutional schema/dataset records securely only in the authorized production environment using `npm run db:import:institution` ([INSTITUTIONAL_ONBOARDING.md](./INSTITUTIONAL_ONBOARDING.md))—never seed synthetic demo fixtures into production.
4. Optional Neon tooling (`apps/web/neon.ts`, `@neon/config`) remains non-mandatory—ACE deploys cleanly with any standard PostgreSQL `DATABASE_URL` (`drizzle-orm` + `postgres`).

---

## 2. Web Candidate: Managed Next.js Hosting (e.g., Vercel)

- **Root Directory:** Configure the hosting project's root directory as `apps/web`.
- **Install / Build:** Standard `npm ci` / `npm run build` (`next build`).
- **Required Environment Variables:**
  - `ACE_APP_ENV`: `"preview"` on staging/early-access branches, `"production"` on official deployments
  - `ACE_STORAGE_MODE`: `"postgres"`
  - `ACE_DB_ENV`: `"development"` (for synthetic preview/testing branches) or `"production"` (official production branch only)
  - `DATABASE_URL`: Pooled/TLS PostgreSQL connection URI (prefer a least-privilege DML database role at runtime)
  - `AUTH_SESSION_SECRET`: Unique 32+ char high-entropy secret (`openssl rand -hex 32`)
  - `AUTH_RATE_LIMIT_SECRET`: Dedicated 32+ char HMAC secret for rate-limit key hashing
  - `ACE_TRUSTED_PROXY_MODE`: `"vercel"` (reads platform `x-vercel-forwarded-for` / `x-real-ip`)
  - `ACE_TRUSTED_ORIGINS`: Canonical deployment origin (`https://your-host.example`)
  - `ATTENDANCE_POC_MODE`: `"false"` (enforced automatically when `ACE_APP_ENV` is `preview` or `production`)
  - `NEXT_PUBLIC_SOURCE_CODE_URL`: Public `https://` URL (tag, commit, or source archive) hosting the exact Corresponding Source for the deployed build (`preview`/`production` fails validation if unset/unsafe); customized forks must publish their own modified source/notices (`LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/third-party/`) rather than pointing at an unmodified upstream link, and must never expose secrets or institutional records
- **Optional Environment Variables:**
  - `ACE_PG_POOL_MAX` (`10` default, tunable `2..25`)
  - `ATTENDANCE_EDIT_WINDOW_MINUTES`
  - `ATTENDANCE_REQUIRED_PERCENT`

---

## 3. Architectural Caveats on Serverless Hosting

- **Read-Only Filesystem (`VERCEL=1`):** When `VERCEL=1`, `JsonWorkspaceStore` avoids writing `.attendance-dev.json` to ephemeral disk, and both `preview` and `production` enforce `ACE_STORAGE_MODE=postgres` with zero silent JSON fallback.
- **Connection Pooling (`apps/web/src/db/index.ts`):** Uses `postgres(url, { max: ACE_PG_POOL_MAX })` (`10` default); always use a pooled connection endpoint (`DATABASE_URL`) across high serverless concurrency and monitor active pool connections per instance.
- **Distributed Rate Limiting & Sessions:** Authentication rate limits (`auth_rate_limits`) and revocable sessions (`auth_sessions`) persist in PostgreSQL so counters and logouts apply consistently across stateless serverless instances; preview/production environments fail closed (`503`) if the rate-limiter DB is unreachable.
- **Preview Branch Privacy Rule:** Public preview deployments (`ACE_APP_ENV=preview`) must pair with isolated preview/testing databases containing anonymized synthetic people and freshly generated test passwords—never copy production PII dumps into preview branches or misrepresent preview links as an official institution portal.
- **No Built-in Object Storage or WebSockets:** External object storage (such as R2/S3) and persistent WebSockets are not implemented in the application.
