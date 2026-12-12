# Configuration

ACE reads runtime settings from standard Node.js/Next.js environment variables (`apps/web/.env.local` locally, or hosting platform environment settings in deployment).

Template file: [`apps/web/.env.example`](../../apps/web/.env.example). Never commit `.env` or `.env.local` files.

---

## Environment Variables

| Variable | Required | Default / Fallback | Purpose | Example |
|---|---|---|---|---|
| `ACE_STORAGE_MODE` | Required | No implicit default; template explicitly selects `json` | Explicit persistence backend selector (`json` \| `postgres`). Rejects missing mode, and rejects `json` in preview/production and prevents accidental remote DB hits when local `.env.local` defines a dev `DATABASE_URL`. | `json` / `postgres` |
| `DATABASE_URL` | Required when `ACE_STORAGE_MODE=postgres` or in production | Unset -> uses local synthetic `.attendance-dev.json` in dev | Pooled PostgreSQL connection string used by Drizzle ORM (`apps/web/src/db/index.ts`) | `postgresql://user:password@localhost:5432/attendance` |
| `ACE_PG_POOL_MAX` | Optional | `10` | Configures maximum Postgres.js connection pool size (`2..25`) for `getDb()` | `10` |
| `DATABASE_URL_UNPOOLED` | Optional | Unset (falls back to `DATABASE_URL` in migrations) | Direct/unpooled PostgreSQL connection used by `npm run db:migrate` (and `pg_advisory_lock`); validated by `env-guard.ts` to match `DATABASE_URL` endpoint & DB name | `postgresql://user:password@ep-dev.region.aws.neon.tech/neondb?sslmode=require` |
| `ACE_APP_ENV` | Recommended (`"preview"` or `"production"` outside local dev) | Inferred from `ACE_DB_ENV` / `ATTENDANCE_POC_MODE` / `NODE_ENV` | Runtime security exposure posture (`development` \| `preview` \| `production`). Both `preview` and `production` disable demo quick-login helpers, enforce strong `AUTH_SESSION_SECRET` (>=32 chars), require `DATABASE_URL`, and fail closed on rate-limit DB errors — even when `ACE_DB_ENV=development` (e.g., testing branches). | `preview` / `production` |
| `ACE_DB_ENV` | Recommended | Inferred from `NODE_ENV` & `ATTENDANCE_POC_MODE` | Explicit database policy tier (`development` or `production`); blocks experimental schema push, remote tests, and synthetic seeds on production | `development` |
| `ACE_RUN_PG_INTEGRATION` | Required for live PG suites/benchmarks | Unset | Fail-closed opt-in (`"true"`) required by `tests/postgres/` and `tests/postgres-lifecycle.integration.ts` alongside loopback-only `DATABASE_URL` validation | `true` |
| `ACE_EXPECTED_NEON_PROJECT_ID` | Optional safety guard | Unset | Fails closed in `env-guard.ts` if local `.neon` or live SQL `current_setting('neon.project_id', true)` differs | `your-neon-project-id` |
| `ACE_EXPECTED_DB_ENDPOINT` | Optional safety guard | Unset | Fails closed in `env-guard.ts` if target endpoint ID (`ep-...`) or hostname disagrees | `ep-your-dev-endpoint` |
| `ACE_ALLOW_DB_SEED` / `ACE_ALLOW_INSTITUTIONAL_IMPORT` / `ACE_ALLOW_PROD_MIGRATION` / `ACE_ALLOW_EXPERIMENTAL_PUSH` | Operation-scoped | Unset | `ACE_ALLOW_DB_SEED=true` allows synthetic demo seeding against remote dev targets; `ACE_ALLOW_INSTITUTIONAL_IMPORT=YES` authorizes institutional onboarding against non-dev targets; `ACE_ALLOW_PROD_MIGRATION=YES` authorizes reviewed `db:migrate` on production; `ACE_ALLOW_EXPERIMENTAL_PUSH=true` allows experimental `db:push` against remote dev targets | `true` / `YES` |
| `ACE_DEMO_DEFAULT_PASSWORD` | Optional (dev/demo only) | Derived only in local PoC/demo fixtures | Override password assigned to synthetic `ACE Demo College` accounts when runtime exposure is `development` | `(dev-only override)` |
| `AUTH_SESSION_SECRET` | Yes in `preview` & `production` | Dev fallback only in `development` mode; **fails closed** in `preview`/`production` if missing, weak, or < 32 chars | High-entropy random key used for HMAC-SHA256 session cookie signatures and `pwTag` password epoch tags | `(openssl rand -hex 32)` |
| `AUTH_RATE_LIMIT_SECRET` | Recommended outside local dev | Falls back to keyed prefix over `AUTH_SESSION_SECRET` | Dedicated secret key for HMAC-SHA256 rate-limit `bucket_key` digests stored in `auth_rate_limits` | `(openssl rand -hex 32)` |
| `ACE_TRUSTED_PROXY_MODE` | Optional | `none` | Controls forwarded header trust for client IP & HTTPS detection (`none`: ignore forwarding headers \| `vercel`: trust `x-vercel-forwarded-for`/`x-real-ip` \| `reverse_proxy`: read rightmost edge hops in `X-Forwarded-For`) | `reverse_proxy` |
| `ACE_TRUSTED_PROXY_HOPS` | Optional (`reverse_proxy` only) | `1` | Number of trusted proxy hops (`1..5`) parsed from rightmost `X-Forwarded-For` entries | `1` |
| `ACE_TRUSTED_ORIGINS` | Optional (recommended behind reverse proxy) | Derived from request host/proto + `nextUrl.origin` | Comma-separated canonical `https://` origin allowlist validated by CSRF origin checks (`verifySameOriginMutationRequest`) | `https://ace.example.edu` |
| `ACE_LOGIN_MAX_ATTEMPTS_IP_ACCOUNT` / `ACE_LOGIN_MAX_ATTEMPTS_ACCOUNT` / `ACE_LOGIN_MAX_ATTEMPTS_IP` / `ACE_LOGIN_WINDOW_MINUTES` / `ACE_LOGIN_COOLDOWN_SECONDS` | Optional | `6` / `12` / `60` / `15`m / `300`s | Overrides PostgreSQL distributed login rate-limit window, attempt caps, and cooldown | `6` / `12` / `60` |
| `ATTENDANCE_POC_MODE` | Recommended explicit `"false"` in production | Treated as enabled unless literally `"false"` (overridden to disabled in `ACE_APP_ENV=preview\|production`) | Enables sample quick-login helpers in local dev and sets `/api/v1/health` `mode` | `false` |
| `ATTENDANCE_EDIT_WINDOW_MINUTES` | Optional | Unset -> direct editing locks at `23:59:59.999` on the session's academic date in the institution's configured IANA timezone | Overrides direct teacher edit cutoff to `openedAt + N minutes` (`resolveServerEditWindowMinutes()`) | `120` |
| `ATTENDANCE_REQUIRED_PERCENT` | Optional | `75` (`DEFAULT_REQUIRED_ATTENDANCE_PERCENT`) | Configures required attendance percentage threshold returned to UI dashboards (`1..100`) | `75` |
| `VERCEL` | Platform-managed | Unset | Skips filesystem reads/writes to `.attendance-dev.json` in read-only Vercel serverless functions (`JsonWorkspaceStore`) | `1` |
| `NEXT_PUBLIC_APP_VERSION` | Auto-injected at build time | Derived from synchronized `apps/web/package.json` inside `apps/web/next.config.ts` | Exposed to client UI (e.g., About ACE dialog) without hardcoding versions in React | `0.1.0` |
| `NEXT_PUBLIC_SOURCE_CODE_URL` | Required in `preview` & `production` | Unset in local dev (`graceful fallback`); **throws build/validation error** in `preview`/`production` | Public `https://` URL (supports `{version}` template) providing the deployed commit's or released tag's Corresponding Source (`AGPL-3.0-only` Section 13). Hosted pre-release/early-access builds must reference the exact deployed commit SHA rather than an unreleased tag. | `https://github.com/neeraajm/ace/commit/<commit-sha>` |
| `BRAND_ASSETS_CDP_PORT` | Optional (tooling only) | `9239` | Chrome DevTools Protocol port used by `npm run brand:assets` | `9239` |
