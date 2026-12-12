# Getting Started

Follow these steps to install dependencies, configure a local environment, and run **ACE (Adaptive Campus Ecosystem)** from a fresh clone using only the public repository files.

---

## 1. Prerequisites

- **Node.js:** v24.7+ (CI uses Node 24; also verified on Node `v25.8.1`)
- **npm:** v10+ or v11+ (verified on npm `11.11.0`)
- **Optional (Database Mode):** Docker with Compose support for local PostgreSQL 18 (`postgres:18-alpine`), or an external PostgreSQL 16+ database
- **Optional (Brand Asset Regeneration):** Python 3 with `fontTools` and Chromium/Google Chrome headless binary

> **Zero-Database Quick Development:** When `ACE_STORAGE_MODE=json` (explicitly selected in `.env.example`), `apps/web` initializes a local synthetic `.attendance-dev.json` (`ACE Demo College`) automatically so you can test the entire UI and test suite without running PostgreSQL.

---

## 2. Fresh Installation

```bash
# Install locked dependencies for the Next.js application
npm --prefix apps/web ci

# Create a local environment file from the template
cp apps/web/.env.example apps/web/.env.local
```

Inspect [CONFIGURATION.md](./CONFIGURATION.md) to customize variables inside `apps/web/.env.local`.

---

## 3. Starting the Application

### Option A: Zero-Database Local Development Mode

```bash
npm run dev
```

Navigate to `http://localhost:3000`. Open `/login` to sign in using development seed accounts (when `ATTENDANCE_POC_MODE=true`).

### Option B: Local PostgreSQL Mode (Docker)

The development Compose service binds to loopback and mounts the PostgreSQL 18 data volume at `/var/lib/postgresql`. Existing installations using the older `/var/lib/postgresql/data` mount must back up and inspect their actual data directory before changing mounts; do not discard old volumes.

Start PostgreSQL using the root [`docker-compose.yml`](../../docker-compose.yml) (or plain `docker run` if `docker compose` plugin is not installed):

```bash
docker compose up -d
# Or without Compose plugin:
# docker run -d --name attendance-pg -v attendance-pg18-data:/var/lib/postgresql -e POSTGRES_USER=attendance -e POSTGRES_PASSWORD=attendance -e POSTGRES_DB=attendance -p 127.0.0.1:5432:5432 postgres:18-alpine
```

Apply committed SQL migrations and seed synthetic demo data once (these are always separate operations):

```bash
ACE_STORAGE_MODE=postgres \
ACE_DB_ENV=development \
DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
DATABASE_URL_UNPOOLED="postgresql://attendance:attendance@localhost:5432/attendance" \
npm run db:migrate

ACE_STORAGE_MODE=postgres \
ACE_DB_ENV=development \
DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance" \
npm run db:seed:demo
```

Configure `ACE_STORAGE_MODE=postgres` and `DATABASE_URL` (for your local or dedicated synthetic development PostgreSQL instance—never your production database) in `apps/web/.env.local`, then start the development server from repository root:

```bash
npm run dev
```

To run the live PostgreSQL integration, concurrency, and parity test suite locally against your loopback Docker PostgreSQL instance (never run against remote or production databases):

```bash
ACE_RUN_PG_INTEGRATION=true \
ACE_STORAGE_MODE=postgres \
ACE_DB_ENV=development \
DATABASE_URL="postgresql://attendance:attendance@localhost:5432/attendance_ci" \
DATABASE_URL_UNPOOLED="postgresql://attendance:attendance@localhost:5432/attendance_ci" \
npm run test:pg
```

---

## 4. Verifying Your Setup

Run the full quality gate from repository root:

```bash
npm run verify
```

All commands operate cleanly without any private `internal/` or `experiments/` folders present.
