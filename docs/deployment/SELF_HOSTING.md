# Self-Hosting Guide

This guide covers running **ACE (Adaptive Campus Ecosystem)** on your own Linux server or virtual machine using Node.js and PostgreSQL.

> **Important Compose Scope Note:** The root [`docker-compose.yml`](../../docker-compose.yml) defines **only the PostgreSQL 18 database service (`postgres:18-alpine`)** for local/infrastructure use. It does **not** currently include an app container `Dockerfile` or full multi-container production compose stack; build and run the Next.js server directly with Node.js (or manage via `systemd` / process manager behind a TLS reverse proxy).

---

## 1. Database Infrastructure Setup

Inspect [`docker-compose.yml`](../../docker-compose.yml) first and replace default development passwords before network exposure:

- Default image: `postgres:18-alpine` (ACE supports PostgreSQL 16+)
- Default port mapping: `5432:5432` (bind to `127.0.0.1:5432:5432` if on the same host behind a proxy)
- Named volume: `pgdata:/var/lib/postgresql/data`

Start PostgreSQL via Docker (or point `DATABASE_URL` at an existing system PostgreSQL 16+ server):

```bash
docker compose up -d postgres
```

---

## 2. Apply Migrations & Build

On the application host (Node.js 24.7+ required):

```bash
npm --prefix apps/web ci

export ACE_STORAGE_MODE="postgres"
export ACE_APP_ENV="production"
export DATABASE_URL="postgresql://ace_app:STRONG_RUNTIME_PASSWORD@127.0.0.1:5432/attendance"
export DATABASE_URL_UNPOOLED="postgresql://ace_migrator:STRONG_OWNER_PASSWORD@127.0.0.1:5432/attendance"
export AUTH_SESSION_SECRET="$(openssl rand -hex 32)"
export AUTH_RATE_LIMIT_SECRET="$(openssl rand -hex 32)"
export ACE_TRUSTED_PROXY_MODE="reverse_proxy"
export ACE_TRUSTED_PROXY_HOPS="1"
export ACE_TRUSTED_ORIGINS="https://attendance.yourdomain"
export ATTENDANCE_POC_MODE="false"
export ACE_DB_ENV="production"
export ACE_ALLOW_PROD_MIGRATION="YES"
export NEXT_PUBLIC_SOURCE_CODE_URL="https://git.institution.edu/team/ace/commit/<deployed-commit-sha>"

# Apply reviewed version-controlled SQL migrations (never use db:push in production)
npm run db:migrate

# Build optimized production Next.js bundle (validates NEXT_PUBLIC_SOURCE_CODE_URL)
npm run build
```

Validate and import your private institutional dataset securely using [INSTITUTIONAL_ONBOARDING.md](./INSTITUTIONAL_ONBOARDING.md) (`npm run db:import:institution`). Never run `db:seed:demo` against a production host.

> **Least-Privilege PostgreSQL Role Separation:** Run `db:migrate` with a transient DDL owner role, then start the runtime Next.js server under a dedicated application role granted only `SELECT`, `INSERT`, `UPDATE`, and `DELETE` on `public.*` runtime tables (`USAGE` on `public` schema, no DDL/DROP privileges).

---

## 3. Start Production Server & Reverse Proxy

Start the built Next.js server:

```bash
NODE_ENV=production \
ACE_APP_ENV="production" \
ACE_STORAGE_MODE="postgres" \
ACE_DB_ENV="production" \
DATABASE_URL="postgresql://ace_app:STRONG_RUNTIME_PASSWORD@127.0.0.1:5432/attendance" \
AUTH_SESSION_SECRET="YOUR_GENERATED_SECRET" \
AUTH_RATE_LIMIT_SECRET="YOUR_GENERATED_RATE_LIMIT_SECRET" \
ACE_TRUSTED_PROXY_MODE="reverse_proxy" \
ACE_TRUSTED_PROXY_HOPS="1" \
ACE_TRUSTED_ORIGINS="https://attendance.yourdomain" \
ATTENDANCE_POC_MODE="false" \
NEXT_PUBLIC_SOURCE_CODE_URL="https://git.institution.edu/team/ace/commit/<deployed-commit-sha>" \
npm run start
```

(`apps/web` starts Next.js listening on `0.0.0.0:3000`.)

> **AGPL Corresponding Source & Privacy Reminder:** Ensure `NEXT_PUBLIC_SOURCE_CODE_URL` hosts the exact code and build files (`package.json`, `apps/web/package-lock.json`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/third-party/`) for your running build—especially if customized—while excluding `.env*`, credentials, and student databases.

Place a TLS reverse proxy (such as Nginx or Caddy) in front forwarding `https://attendance.yourdomain` -> `http://127.0.0.1:3000` with standard `X-Forwarded-Proto: https`, `X-Forwarded-Host`, and `X-Forwarded-For` headers alongside `ACE_TRUSTED_PROXY_MODE="reverse_proxy"` so `att_session` cookies receive `Secure`, HSTS is active, Same-Origin CSRF checks match cleanly, and PostgreSQL rate limiting reads the true edge client IP rather than trusting arbitrary client headers. Keep proxy and server access logs free of request bodies, `Cookie` headers, and `.env` dumps.

---

## 4. Verification

```bash
curl -sS https://attendance.yourdomain/api/v1/health
curl -sS https://attendance.yourdomain/api/v1/health/ready
```

Confirm `/api/v1/health` reports `"mode": "official"` and `"databaseConfigured": true`, and `/api/v1/health/ready` returns HTTP `200` with `"ready": true` and `"migrations": "up_to_date"`.
