# Deployment Overview

ACE runs as a single Next.js web/API application (`apps/web/`) connected to PostgreSQL.

---

## Supported Deployment Topologies

1. **Self-Hosted Server / Linux Host (`Node.js` + PostgreSQL):** Build and serve `apps/web` with Node.js behind a TLS reverse proxy, backed by a PostgreSQL 16+ server (including the Postgres service defined in `docker-compose.yml`). See [SELF_HOSTING.md](./SELF_HOSTING.md).
2. **Serverless / Managed Cloud (`Next.js` + Managed PostgreSQL):** Deploy `apps/web` to a Node-compatible Next.js host (candidate: Vercel Hobby) paired with managed PostgreSQL (candidate: Neon). See [CLOUD_HOSTING.md](./CLOUD_HOSTING.md).

---

## Production & Public Preview Responsibilities (Mandatory)

Before exposing any deployment to users outside local development (`ACE_APP_ENV=preview` or `ACE_APP_ENV=production`):

- Set `ACE_APP_ENV=preview` for invite-only/staging environments or `ACE_APP_ENV=production` for official production deployments. Never expose development mode (`ALLOW_DEMO_HELPERS`) on any public URL; both `preview` and `production` suppress `/login` quick-login helpers, enforce PostgreSQL persistence (`ACE_STORAGE_MODE=postgres`), and enforce fail-closed auth rate limits.
- Configure `DATABASE_URL` against an isolated dedicated PostgreSQL database (never connect a preview deployment to real institutional student data). Prefer least-privilege runtime DML database roles outside `db:migrate`.
- Generate and set high-entropy random secrets (`AUTH_SESSION_SECRET` minimum 32 chars + optional `AUTH_RATE_LIMIT_SECRET`). Missing or weak values fail closed on auth endpoints.
- Configure `ACE_TRUSTED_PROXY_MODE` (`none` | `vercel` | `reverse_proxy`), `ACE_TRUSTED_PROXY_HOPS`, and `ACE_TRUSTED_ORIGINS` cleanly so client IP extraction and Same-Origin CSRF checks cannot be spoofed.
- Set `NEXT_PUBLIC_SOURCE_CODE_URL` at build time to a verified public `https://` URL hosting the Corresponding Source of the exact deployed version (GNU AGPL v3.0 Section 13). Modified deployments must publish and link to their own modified source/archive rather than pointing solely at upstream; preserve `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `licenses/third-party/` (`OFL-1.1`, `Apache-2.0`, `LGPL-3.0`, `CC-BY-4.0`) with build artifacts and never expose `.env*` secrets or student records under a source offer.
- Onboard real institutional data and credentials securely via [`INSTITUTIONAL_ONBOARDING.md`](./INSTITUTIONAL_ONBOARDING.md) (`db:import:institution`); public previews must use anonymized synthetic fixtures only.
- Terminate HTTPS in front of Next.js so `att_session` cookies carry `Secure` and HSTS (`Strict-Transport-Security`), per-request nonce CSP, and `no-store` cache headers protect browser sessions.
- Configure periodic PostgreSQL backups ([BACKUP_RESTORE.md](./BACKUP_RESTORE.md)) and keep server logs redacted (zero raw cookies, passwords, or `.env` strings).
- Verify liveness via `GET /api/v1/health` (`ok: true`, `mode: "official"`, `sourceCodeConfigured: true`, `databaseConfigured: true`) and dependency readiness via `GET /api/v1/health/ready` (`ready: true`, `migrations: "up_to_date"`, `dataset: "initialized"`).
