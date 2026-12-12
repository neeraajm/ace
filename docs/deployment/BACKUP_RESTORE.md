# Backup, Restore & Recovery

ACE does not currently bundle automated scheduled backup cron jobs inside `apps/web/`. Deploying administrators are responsible for scheduling and testing PostgreSQL backups.

---

## 1. PostgreSQL Backups (Recommended Production Procedure)

Take consistent logical backups using `pg_dump` before upgrades or on an automated daily schedule:

```bash
# Compressed custom-format dump suitable for pg_restore
pg_dump --format=custom --no-owner --no-acl \
  --dbname="$DATABASE_URL" \
  --file="attendance-backup-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

Store encrypted backups off-host and verify restores periodically in a separate disposable database. Never export `.env*`, `AUTH_SESSION_SECRET`, `AUTH_RATE_LIMIT_SECRET`, or temporary generated credentials alongside backups, and never restore an institutional backup into a preview/development branch without first scrubbing personal fields.

---

## 2. Restoring PostgreSQL

Restore into an empty target database using `pg_restore`:

```bash
pg_restore --clean --if-exists --no-owner --no-acl \
  --dbname="$TARGET_DATABASE_URL" \
  attendance-backup-YYYYMMDDTHHMMSSZ.dump
```

After restoring, restart the web application server so pooled connections and live queries reflect the restored database, optionally revoke stale restored `auth_sessions` / clear `auth_rate_limits` if recovering from an incident (`DELETE FROM auth_sessions;` forces clean re-authentication), then verify `/api/v1/health/ready` and recent attendance logs.

---

## 3. Local JSON Dev Store Backups (Development Only)

When `ACE_STORAGE_MODE=json` is explicitly configured, all local state lives in a single JSON file: `apps/web/.attendance-dev.json`.

- **Backup:** Copy `apps/web/.attendance-dev.json` while dev requests are idle.
- **Restore:** Stop `next dev`, overwrite `apps/web/.attendance-dev.json`, and restart `next dev` (clears in-memory `__attendanceJsonDevSlot`).
- **Reset to Initial Seed State:** Stop the server, delete `apps/web/.attendance-dev.json`, and start again (`JsonWorkspaceStore` regenerates the initial dataset).

---

## 4. Migration Recovery & Disaster Recovery

1. **Before Schema Changes:** Snapshot the database with `pg_dump` before running `db:migrate`.
2. **Failed Schema Update or Unplanned Schema Change:** Restore the pre-change database dump and redeploy the previous known-good Git commit, or apply a reviewed **forward corrective migration** cleanly. Rolling back application code alone does **not** undo applied SQL migrations.
3. **Retention Recommendation:** Keep automated daily backups with short-term daily + longer-term weekly archival outside the application host according to institutional retention policies.
