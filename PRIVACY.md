# Privacy & Data Handling Overview

This document describes the technical data-handling behavior implemented in the **ACE (Adaptive Campus Ecosystem)** software application.

> **Important Scope Notice:** This document is a technical description of software behavior—it is **not** a legal opinion, regulatory compliance certification, or an institutional privacy policy. Each school, college, or administrator deploying ACE acts as the data controller for its users and must provide appropriate legal notices, institutional policies, and lawful processing safeguards under applicable local laws.

---

## 1. Categories of Data Processed

Based strictly on the current schema and API implementation:

1. **Account & Authentication Data (`users`, `role_assignments`, `auth_sessions`, `auth_rate_limits`):**
   - Login identifier (`loginIdentifier`), display name, salted password hash (`argon2id` on Node 24+, `scrypt` fallback), account status (`active` / `disabled`), role (`student`, `teacher`, `class_teacher`, `substitute`, `cr`, `admin`), and assigned class scope.
   - Server-tracked session records (`auth_sessions`) storing only the SHA-256 `token_digest` of the issued bearer cookie (never the plaintext session token), role/class snapshot at issuance (`role_at_issue`, `class_id_at_issue`), expiry, bounded idle `last_seen_at` timestamps (updated at most once every 6 hours), and explicit `revoked_at` / `revoke_reason` timestamps on logout, password change, deactivation, or privilege change.
   - Distributed authentication rate-limit counters (`auth_rate_limits`) keyed exclusively by HMAC-SHA256 digests (`bucket_key` derived using `AUTH_RATE_LIMIT_SECRET` / `AUTH_SESSION_SECRET`) rather than storing raw client IP addresses or unhashed login identifiers.
   - HTTP-only HMAC-SHA256 signed session cookie (`att_session`) carrying `jti`, `userId`, `institutionId`, expiration timestamp (`expMs`), and a keyed HMAC fingerprint of the current password hash (`pwTag`).
2. **Academic & Roster Identity (`students`, `class_enrollments`, `classes`, `subjects`):**
   - Student display name, numeric roll number (`rollNo`), configurable student identifier (`studentCode` / `studentIdentifier`, which institutional deployments may map to local registration numbers, USN, or government student IDs), enrollment status (`active` / `inactive`), and selected subject enrollments (`enrolledSubjectIds`).
3. **Attendance, Audit & Correction Records:**
   - Period attendance sessions (`attendance_sessions`) with frozen roster snapshots (`roster_snapshot_entries`) at session open time, per-student statuses (`present`, `absent`, `late`, `excused`, `pending`), post-verification amendment revisions (`attendance_revisions` with actor ID, role, reason, and timestamp), student correction requests (`correction_requests`), and operational audit trail records (`audit_events`).
4. **Browser Preferences & Offline Sync Queue:**
   - Theme selection (`light`, `dark`, `system`) stored in browser `localStorage` (`attendance-theme`, key retained for compatibility).
   - Timetable break-visibility toggle (`ace_timetable_show_breaks_v1`) stored in browser `localStorage`.
   - Teacher pending attendance edits queued temporarily in browser IndexedDB (`ace_attendance_offline_v1`), partitioned by `userId` and `institutionId` with a 24-hour maximum retention TTL (and in-memory fallback when IndexedDB is unavailable). Clicking **Sign Out** automatically flushes queued changes when online, pauses with a **Stay Signed In / Retry Sync / Discard & Sign Out** prompt if offline or sync fails, purges all queued entries for the user upon explicit discard or unrecoverable `401` session expiry/revocation, and purges foreign-user or cross-institution entries upon sign-in so pending student edits never persist across users on shared devices.

---

## 2. Storage, Retention & Logging Behavior

- **PostgreSQL Persistence Mode (`ACE_STORAGE_MODE=postgres`, mandatory in production):** Records persist in PostgreSQL via Drizzle ORM (`PgWorkspaceStore`). No silent fallback to JSON occurs if PostgreSQL fails or is empty.
- **Development JSON Store (explicit `ACE_STORAGE_MODE=json`):** State persists to a local synthetic workspace file `apps/web/.attendance-dev.json` (`JsonWorkspaceStore`) and in a Node dev cache slot (`__attendanceJsonDevSlot`). This fallback is explicitly prohibited in production and skipped for disk writes when `VERCEL=1`.
- **Retention & Erasure:** Automatic time-based data purging or automated GDPR/user self-erasure workflows are **not** currently implemented in the application. Deactivating a student marks `enrollmentStatus = "inactive"` and closes active enrollment records (`effective_to`) without deleting past immutable session snapshots or historical attendance records.
- **Logging & Audit Minimization:** Domain mutations append structured entries to `audit_events` referencing internal user/entity IDs without storing plaintext credentials, session tokens, or request bodies; authentication audit events (`auth.*`) are filtered out of Class Teacher class-hub audit feeds. Server stdout runs without exporting telemetry to third-party SaaS endpoints, and production operators should avoid logging raw `Cookie` headers, `Authorization` headers, or unredacted JSON error dumps.
- **CSV Export Neutralization:** Client-generated CSV exports (`Student`, `Session`, `Audit`) escape leading spreadsheet formula trigger prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) via `sanitizeCsvCell()` to prevent formula injection in spreadsheet software.

---

## 3. Access Control Boundaries

- **Students:** May read only their own attendance statistics, calendar breakdown, timetable schedule, profile details, and correction requests, and submit correction requests for their own finalized sessions.
- **Subject Teachers:** May view teacher dashboard schedules and open/sync/confirm/amend sessions for subjects assigned to them (cannot view class-wide cross-teacher hubs or edit class master timetables/rosters).
- **Class Teachers:** Scoped strictly to their assigned class (`classId`); may view class-wide attendance across all subjects, amend finalized sessions with mandatory reasons, edit effective-dated timetable rules and single-day exceptions, manage student rosters, and resolve student correction requests.
- **UI Data Minimization:** Zero third-party analytics scripts, advertising trackers, or external SaaS monitoring SDKs are bundled in `apps/web`.

---

## 4. External Dependencies

- **Google Fonts (Build Time):** `next/font/google` fetches the `Zalando Sans Expanded` variable font asset during Next.js build/dev optimization so runtime browsers receive self-hosted static font files from the app origin rather than calling external tracking endpoints.
- **PostgreSQL Host (Deployment Choice):** Self-hosted Docker Postgres or managed PostgreSQL (e.g., Neon) chosen and operated by the deploying administrator.

---

## 5. Known Privacy Limitations & Pre-Deployment Requirements

1. **Strict Separation of Demo Seed vs. Institutional Onboarding & Preview Data Anonymization:** Bundled sample data (`apps/web/src/server/fixtures/demo-college.json`) is strictly synthetic (`ACE Demo College`) and restricted to development (`npm run db:seed:demo`). Real institutions must onboard through validated external datasets using `npm run db:import:institution`. Invite-only preview/staging branches (`ACE_APP_ENV=preview`) must **never** receive copies of real student names, roll/registration IDs, credentials, or production backups; preview datasets must replace all personal fields with synthetic aliases and freshly generated credentials.
2. **Demo Helper & Public-Facing Guard:** When `ACE_APP_ENV=preview` or `production` (or `ATTENDANCE_POC_MODE="false"`), `/api/v1/auth/me` and `/login` automatically suppress all sample quick-login helpers and default passwords, and fail closed if PostgreSQL or `AUTH_SESSION_SECRET` is misconfigured.
3. **No Automated Self-Service Account Deletion:** Administrators must manage account provisioning, password resets (outside authenticated self-service change-password), and institutional archival/deletion policies directly in PostgreSQL.
4. **Transport Security:** Always terminate TLS/HTTPS in front of Next.js in deployment so `att_session` cookies automatically carry `Secure`.
5. **License Scope vs. Personal Data Privacy:** ACE's `AGPL-3.0-only` open-source software license ([docs/legal/LICENSING.md](./docs/legal/LICENSING.md)) applies strictly to source code, build scripts, and notice obligations—it never permits or requires sharing `.env*`, session signing secrets, institutional student records, or database backups as "Corresponding Source".

---

## 6. Privacy Questions & Disclosure Channels

- **Institutional deployments:** Students, faculty, and staff should direct data-access, correction, or institutional privacy policy inquiries to their deploying school, college, or administrator.
- **Security or privacy vulnerabilities in upstream ACE software:** Report confidentially through [GitHub Private Vulnerability Reporting](https://github.com/neeraajm/ace/security/advisories/new) ([SECURITY.md](./SECURITY.md))—never post suspected exploits or confidential details publicly.
- **General upstream privacy & data-handling questions:** Start a public conversation in [GitHub Discussions](https://github.com/neeraajm/ace/discussions) or write to **ACE** at [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com) (using sanitized, non-confidential details only).
