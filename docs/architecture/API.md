# REST API Reference (`/api/v1`)

All production HTTP endpoints are implemented as Next.js Route Handlers under `apps/web/src/app/api/v1/` and validated with Zod before delegating to `AttendanceService`.

- **Authentication & Security Guards:** Cookie-based HTTP-only, server-tracked signed session (`att_session` backed by `auth_sessions`). Protected routes return `401 { "error": "Authentication required" }` when unauthenticated or revoked. Mutations enforce Same-Origin/Fetch-Metadata CSRF checks (`403 CSRF_ORIGIN_REJECTED`), `application/json` content-type validation (`415`), and bounded request payload sizes (`413`). Responses include `Cache-Control: no-store, no-cache, must-revalidate, private`.
- **Error Envelope:** Errors return `{ "error": string, ...optionalDetails }` with standard HTTP status codes (`400`, `401`, `403`, `404`, `409`, `413`, `415`, `422`, `429`, `503`).

---

## 1. System & Health

### `GET /api/v1/health`

- **Auth:** Public (`None`)
- **Purpose:** Inexpensive application liveness check (`checkType: "liveness"`). Validates storage-mode configuration statically without opening PostgreSQL connections or triggering migrations/seeding. Returns `503` if runtime configuration is invalid (e.g., `ACE_STORAGE_MODE=json` in production).

Example response (`200`):

```json
{
  "ok": true,
  "checkType": "liveness",
  "readinessEndpoint": "/api/v1/health/ready",
  "service": "ace-web",
  "mode": "official",
  "storageMode": "postgres",
  "license": "AGPL-3.0-only",
  "sourceCodeConfigured": true,
  "databaseConfigured": true,
  "nowUtc": "2026-12-11T06:00:00.000Z"
}
```

### `GET /api/v1/health/ready`

- **Auth:** Public (`None`)
- **Purpose:** Bounded (`<= 3s`), read-only dependency readiness check (`checkType: "readiness"`). In `postgres` mode, verifies connectivity, core schema initialization (`public.institutions`), migration currency (`drizzle.__drizzle_migrations` vs committed `apps/web/drizzle/`), and initialized institution data without exposing database names, hostnames, credentials, or SQL error messages. Returns `200` when ready or `503` (`DATABASE_UNAVAILABLE`, `DATABASE_UNINITIALIZED`, `MIGRATIONS_PENDING`, `DATASET_UNINITIALIZED`, or `CONFIGURATION_INVALID`). Never modifies schema or seeds data.

Example ready response (`200`):

```json
{
  "ok": true,
  "ready": true,
  "checkType": "readiness",
  "service": "ace-web",
  "status": "ready",
  "code": "READY",
  "mode": "official",
  "storageMode": "postgres",
  "databaseRequired": true,
  "checks": {
    "config": "valid",
    "connection": "up",
    "schema": "initialized",
    "migrations": "up_to_date",
    "dataset": "initialized"
  },
  "nowUtc": "2026-12-11T06:00:00.000Z"
}
```

---

## 2. Authentication

### `GET /api/v1/auth/me`

- **Auth:** Optional cookie (validates configured `AUTH_SESSION_SECRET` strength first; fails closed with `500` in `preview`/`production` if misconfigured)
- **Response (`200`):** `{ "user": PublicUser | null, "demoAccounts": PublicUser[], "demoMode": boolean }` (`demoAccounts` is `[]` and `demoMode` is `false` in `ACE_APP_ENV=preview|production` or when `ATTENDANCE_POC_MODE=false`).

### `POST /api/v1/auth/login`

- **Auth:** Public (`application/json` bounded to `8 KiB`)
- **Rate Limits:** Atomic PostgreSQL `auth_rate_limits` (defaults per 15m / `300s` cooldown: `6` ip+account, `12` account, `60` ip; returns `429` + `Retry-After`). Fails closed (`503`) if rate limiter DB is unavailable in `preview`/`production`.
- **Body:** `{ "loginIdentifier": string (1..120), "password": string (1..256) }`
- **Success (`200`):** Creates `auth_sessions` row, sets HTTP-only `att_session` cookie (7-day TTL, `SameSite=Lax`, `Secure` when HTTPS), and returns `{ "user": PublicUser }`.
- **Errors:** `400` missing/malformed fields, `401 Invalid login ID or password`, `403` CSRF rejection, `413` payload too large, `415` unsupported media type, `429` rate limit exceeded (`Retry-After`), `503` fail-closed DB/limiter unavailable.

Example request/response:

```json
// POST /api/v1/auth/login
{ "loginIdentifier": "faculty.demo", "password": "SamplePassword123" }

// 200 OK
{
  "user": {
    "id": "00000000-0000-4000-8000-000000000001",
    "institutionId": "00000000-0000-4000-8000-000000000010",
    "loginIdentifier": "faculty.demo",
    "displayName": "Sample Faculty",
    "role": "teacher",
    "classId": "00000000-0000-4000-8000-000000000100",
    "studentId": null,
    "isClassTeacher": false
  }
}
```

### `POST /api/v1/auth/logout`

- **Auth:** Same-origin `POST` + optional session cookie
- **Success (`200`):** Revokes the tracked server `auth_sessions` row (`revoke_reason = 'logout'`) so pre-logout copied cookies fail immediately, clears `att_session` (`maxAge: 0`), and returns `{ "ok": true }`.

### `POST /api/v1/auth/change-password`

- **Auth:** Required (`Any active role`)
- **Rate Limits:** `8` attempts per 15 minutes per user ID and `20` attempts per 15 minutes per trusted client IP (`429` with `Retry-After` header). Fails closed in `preview`/`production` if storage unavailable.
- **Body:** `{ "currentPassword": string, "newPassword": string, "confirmPassword": string }` (new password must be 8–128 chars, contain >= 1 letter and >= 1 digit, and differ from current).
- **Success (`200`):** Re-hashes password, atomically revokes all prior `auth_sessions` rows for the caller, appends `auth.password_changed` audit event, issues rotated tracked `att_session` cookie with updated `pwTag` & `jti`, and returns `{ "ok": true, "user": PublicUser, "message": string }`.
- **Errors:** `400` policy/current-password mismatch, `403` CSRF rejection, `404` missing active account, `429` rate limit exceeded.

---

## 3. Student Portal

### `GET /api/v1/me/attendance`

- **Auth & Role:** Required (`student` only -> non-students receive `403`)
- **Success (`200`):** Returns student attendance summary, cumulative trends (`trendOverall`, `bySubject[].trend`), `bySubject`, `todayPeriods`, `weeklyRules`, `corrections`, `attendancePolicy`, `institution` (including `timezone`), `todayDate` (with `todayKolkata` backwards-compatible alias), `institutionTimezone`, `classroom`, and recent confirmed records. Provisional unconfirmed sessions are excluded.

### `GET /api/v1/me/calendar?month=YYYY-MM`

- **Auth & Role:** Required (`student` only -> `403` for non-students)
- **Query Params:** Optional `month` (`YYYY-MM`, defaults to current month in the institution's configured IANA timezone)
- **Success (`200`):** Returns `month`, `todayDate`, `todayKolkata` (backwards-compatible alias), `institutionTimezone`, daily calendar grid statuses (`full_present`, `partial`, `full_absent`, `holiday`, `half_day`, `pending`, `future`), and day period breakdowns for the selected month.

### `POST /api/v1/me/corrections`

- **Auth & Role:** Required (`student` only -> `403` for non-students)
- **Body:** `{ "sessionId": string (min 1), "reason": string (4..400 chars) }`
- **Success (`201`):** `{ "correction": StoredCorrectionRequest }`
- **Errors:** `400` invalid reason/schema, `403` student not in session snapshot, `404` finalized session not found, `409` pending correction already exists for record.

---

## 4. Teacher Schedule & Roll-Call Sessions

### `GET /api/v1/teacher/dashboard?date=YYYY-MM-DD`

- **Auth & Role:** Required (`teacher`, `class_teacher`, `admin` -> `403` for `student`)
- **Query Params:** Optional `date` (`YYYY-MM-DD`, defaults to today in the institution's configured IANA timezone)
- **Success (`200`):** `{ todayDate, todayKolkata, academicDate, institutionTimezone, institutionShortName, classroom, subjects, staff, isHoliday, holidayReason, periods, pendingCorrections }`, marking active (`isActiveNow`), upcoming (`isNext`), and own (`isOwnPeriod`) hours plus session summary counts (`todayKolkata` is preserved as an alias equal to `todayDate`).

### `POST /api/v1/periods/session`

- **Auth & Role:** Required (`teacher`, `class_teacher`, `admin`; `403` for `student` and `cr`)
- **Body:** `{ "classId"?: string, "academicDate": "YYYY-MM-DD", "periodSeq": int (1..12), "subjectId": string }`
- **Behavior:** Idempotently retrieves existing session for `(classId, academicDate, periodSeq, subjectId)` or creates a provisional `collecting` session snapshotting active enrolled students for the subject as provisionally `present`. Validates class and subject existence within the caller's institution and rejects cross-class/subject access cleanly.
- **Success (`200`):** `{ "session": StoredPeriodSession }`
- **Errors:** `400` validation error, `403` unauthorized role or class/subject scope mismatch, `404` class or subject not found, `409` cancelled hour.

### `GET /api/v1/sessions/[sessionId]`

- **Auth & Role:** Required (assigned/co-taught subject `teacher`, assigned `class_teacher`, `admin`, or class-scoped `substitute`; `403` for `student`, `cr`, or unrelated teachers; `404` session missing or cross-institution)
- **Success (`200`):** Returns `{ session, lifecycle, editableUntilIso, verifiedAtIso, institutionTimezone, classroom, subjectName, subjectCode, teacherName, canEditDirect, canEditDraft, canConfirm, canAmend, revisions, serverTimeIso }`.
- **Errors:** `403` forbidden, `404` session not found.

### `POST /api/v1/sessions/[sessionId]/sync`

- **Auth & Role:** Required (assigned subject teacher / co-faculty, assigned `class_teacher`, or `admin`)
- **Body:**
  ```json
  {
    "batchId": "batch_string_min8",
    "confirm": false,
    "mutations": [
      {
        "mutationId": "mut_uuid_min8",
        "studentId": "student-uuid",
        "status": "absent",
        "clientRevision": 1,
        "clientTimestampMs": 1796900000000
      }
    ]
  }
  ```
- **Behavior:** Applies deduplicated incremental status mutations (`present` | `absent` | `excused` | `late`, max 200 per batch). When `confirm: true`, transitions unverified sessions to `finalized` with `verifiedAtIso` so records count toward official statistics.
- **Success (`200`):** Returns full `SessionDetailPayload` plus `{ idempotentReplay, batchId }`. Duplicate concurrent submissions sharing a `batchId` / `mutationId` recover cleanly as idempotent replays without failing on stale optimistic locks.
- **Errors:** `400` unknown student or invalid payload, `403` unauthorized actor, `404` session missing, `409` `SESSION_CANCELLED`, `SESSION_LOCKED` (after direct edit window), `VERSION_CONFLICT` (another teacher modified student record at newer revision), or `CONCURRENT_UPDATE`.

### `POST /api/v1/sessions/[sessionId]/finalize`

- **Auth & Role:** Required (assigned teacher/co-faculty, assigned `class_teacher`, or `admin`)
- **Body:** `{ "expectedVersion": int (>=1), "finalize": boolean (default true), "statuses": Record<studentId, "pending"|"present"|"absent"|"excused"|"late"> }`
- **Behavior:** Optimistically locks on `expectedVersion`; rejects `pending` records with `422` when `finalize: true`.
- **Success (`200`):** `{ "session": StoredPeriodSession }`
- **Errors:** `400`, `403`, `404`, `409` stale version / cancelled, `422` pending student status on finalize.

### `POST /api/v1/sessions/[sessionId]/amendments`

- **Auth & Role:** Required (session teacher/co-faculty, assigned `class_teacher`, or `admin`)
- **Body:** `{ "studentId": string, "newStatus": "present"|"absent"|"excused"|"late", "reason": string (3..300 chars) }`
- **Behavior:** Appends an immutable `StoredRevision` entry and `audit_events` record on finalized sessions using optimistic `revision` + session `version` matching when the new status differs from current status.
- **Success (`200`):** `{ "session": StoredPeriodSession, "revision": StoredRevision }`
- **Errors:** `400` invalid reason / identical status / pending status, `403` unauthorized, `404` session or snapshot student not found, `409` session not finalized yet or concurrent modification conflict.

---

## 5. Class Teacher Hub & Corrections

### `GET /api/v1/classes/[classId]/overview?date=YYYY-MM-DD`

- **Auth & Role:** Assigned `class_teacher` or `admin` (`canManageClassTimetable` -> `403` otherwise; `404` if `classId` unknown)
- **Success (`200`):** Returns `ClassOverviewPayload` (`todayDate`, `todayKolkata`, `academicDate`, `institutionTimezone`, `classroom`, `subjects`, `teachers`, `isHoliday`, `periodFeed`, `studentHealth`, `todayAbsentees`, `timetableRules`, `timetableVersions`, `calendarExceptions`, `pendingCorrections`, `recentSessions`, `recentRevisions`, `recentAuditEvents`).

### `POST /api/v1/classes/[classId]/timetable/rules`

- **Auth & Role:** Assigned `class_teacher` or `admin`
- **Body:** `{ "effectiveFrom": "YYYY-MM-DD", "rules": [{ "dayOfWeek": 1..7, "periodSeq": 1..12, "subjectId": string, "teacherUserId": string, "startLocalTime": "HH:mm", "endLocalTime": "HH:mm" }] }` (1..60 rules)
- **Behavior:** Rejects backdated `effectiveFrom` (`validateNonRetroactiveEdit` -> `409`). Closes prior overlapping rules with `effectiveTo = effectiveFrom - 1 day` and inserts new versioned rules.
- **Success (`201`):** `{ "rules": TimetableRuleInput[] }`

### `POST /api/v1/classes/[classId]/schedule/exceptions`

- **Auth & Role:** Assigned `class_teacher` or `admin`
- **Body:** `{ "academicDate": "YYYY-MM-DD", "type": "holiday"|"half_day"|"swap"|"extra_session"|"time_shift"|"cancellation", "targetPeriodSeq": int|null, "reason": string (2..240), "payload": { subjectId?, teacherUserId?, startLocalTime?, endLocalTime?, periodSeq? } }`
- **Success (`201`):** `{ "exception": CalendarExceptionInput }`
- **Errors:** `409` past date or finalized date modification blocked.

### `POST /api/v1/classes/[classId]/students`

- **Auth & Role:** Assigned `class_teacher` or `admin` (`canManageClassTimetable` enforced for **both** `previewOnly: true` CSV validation and actual creates)
- **Body (Union, capped at `320 KiB`):**
  1. Single student: `{ "rollNo": int (1..999), "studentCode": string (2..40), "displayName": string (2..120), "loginIdentifier"?: string }`
  2. CSV import: `{ "csvText": string (<=256 KiB, <=1000 lines), "previewOnly"?: boolean }`
- **Success (`200` preview / `201` created):** Returns CSV preview (`rows`, `errors`) when `previewOnly: true`, or `{ "students": StoredStudent[], "generatedCredentials": ... }` (`201`).
- **Errors:** `400` invalid CSV rows, `403` forbidden, `409` duplicate active roll number, student code, or login identifier, `413` oversized payload.

### `PATCH /api/v1/classes/[classId]/students/[studentId]`

- **Auth & Role:** Assigned `class_teacher` or `admin`
- **Body:** `{ "displayName"?: string (2..120), "rollNo"?: int (1..999), "enrollmentStatus"?: "active"|"inactive" }`
- **Success (`200`):** `{ "student": StoredStudent }` (`404` if class or student does not exist in institution; `409` on class-scoped roll number collision). Marking `enrollmentStatus: "inactive"` closes active `class_enrollments.effective_to`, while historical session snapshots stay intact.

### `POST /api/v1/corrections/[correctionId]/resolve`

- **Auth & Role:** Period teacher/co-faculty, assigned `class_teacher`, or `admin` (`canResolveCorrection`)
- **Body:** `{ "decision": "approved"|"rejected", "newStatus"?: "present"|"absent"|"excused"|"late", "resolutionNote": string (max 300) }`
- **Behavior:** Atomically resolves only `pending` requests using optimistic record revision guards; when `decision === "approved"` and `newStatus` differs from the recorded status, amends the record, bumps session version, and appends both `attendance_revisions` and `audit_events`.
- **Success (`200`):** `{ "correction": StoredCorrectionRequest }` (`409` if already resolved or modified concurrently).
