# Authorization & Access Control

Authorization checks execute strictly on the server inside API Route Handlers and `AttendanceService` methods. UI route redirects (such as sending `student` users away from `/teach`) complement—but never replace—server guards.

---

## 1. Implemented Roles

`role_type` in `apps/web/src/db/schema.ts` defines six enum values, while active product enforcement uses four primary operational roles:

| Role | Implemented Status | Scope |
|---|---|---|
| `student` | **Active** (full UI & API) | Bound strictly to own `studentId` and `enrolledSubjectIds` within their class |
| `teacher` | **Active** (full UI & API) | Bound to assigned subjects/sessions within their class |
| `class_teacher` | **Active** (full UI & API) | Teacher capabilities plus management authority strictly for `classes.classTeacherUserId === actor.id` |
| `admin` | **Active in API / DB** (shares `/teach` & `/class-teacher` views) | Institution-wide override across `canManageClassTimetable` and `canAmendPeriodRecord` |
| `cr` | Enum + sync/open block | Explicitly denied from opening sessions (`403`) and syncing roll-call mutations (`403`) |
| `substitute` | Enum only | Present in schema enum and `AppRole` type; no active delegation/grant API or UI flow implemented |

---

## 2. Authoritative Guard Helpers

1. **`canAmendPeriodRecord()` (`features/attendance/metrics.ts`):**
   - Returns `false` immediately for `student` and `cr`.
   - Returns `true` for `admin`.
   - Returns `true` for `class_teacher` when `actor.id === class.classTeacherUserId` (allowing amendments on any teacher's session in their class).
   - Returns `true` for `teacher` (or `class_teacher` of another class) only if `actor.id === session.teacherUserId` **or** `actor.id` appears in `subject.assignedTeacherUserIds` (supporting co-taught subjects).
2. **`canResolveCorrection()` (`features/attendance/metrics.ts`):**
   - Delegates directly to `canAmendPeriodRecord()`.
3. **`canManageClassTimetable()` (`features/timetable/schedule-resolver.ts`):**
   - Returns `true` for `admin`, or `class_teacher` strictly matching `class.classTeacherUserId === actor.id`.
   - Returns `false` for `teacher`, `student`, `cr`, and `substitute`.

---

## 3. Verified Endpoint Permissions Matrix

| Operation / Endpoint | `student` | `teacher` | `class_teacher` (Assigned Class) | `admin` | Notes |
|---|---|---|---|---|---|
| `GET /api/v1/health` | Public | Public | Public | Public | Liveness only; no DB query or PII |
| `GET /api/v1/health/ready` | Public | Public | Public | Public | Bounded read-only readiness; no infra/PII leaks |
| `POST /api/v1/auth/{login,logout}` | Allowed | Allowed | Allowed | Allowed | Active users only for login |
| `POST /api/v1/auth/change-password` | Self only | Self only | Self only | Self only | Rate-limited (`429`) |
| `GET /api/v1/me/{attendance,calendar}` | Own data | `403` | `403` | `403` | Requires `role === "student"` & `studentId` |
| `POST /api/v1/me/corrections` | Own finalized record | `403` | `403` | `403` | Must belong to session snapshot |
| `GET /api/v1/teacher/dashboard` | `403` | Allowed | Allowed | Allowed | Shows `isOwnPeriod` markers |
| `POST /api/v1/periods/session` | `403` | Assigned/co-taught subject | Allowed | Allowed | Denies `student`, `cr`, out-of-class `substitute`, and unrelated subject teachers (`403` / `404`) |
| `GET /api/v1/sessions/[sessionId]` | `403` | Assigned/co-taught subject | Assigned class (`403` other) | Allowed | Strict `canAmendPeriodRecord()` guard + `substitute` class scope check; exposes `canEditDirect`, `canConfirm`, `canAmend` |
| `POST /api/v1/sessions/[sessionId]/sync` | `403` | Own/co-taught subject | Any session in class | Allowed | Blocked once `locked` (`409 SESSION_LOCKED`) |
| `POST /api/v1/sessions/[sessionId]/finalize` | `403` | Own/co-taught subject | Any session in class | Allowed | Requires `expectedVersion` match |
| `POST /api/v1/sessions/[sessionId]/amendments` | `403` | Own/co-taught subject | Any finalized session in class | Allowed | Requires reason (`>=3` chars) |
| `GET /api/v1/classes/[classId]/overview` | `403` | `403` | Assigned class (`404` other) | Allowed | Enforces `canManageClassTimetable()` |
| `POST /api/v1/classes/[classId]/timetable/rules` | `403` | `403` | Assigned class (non-retroactive) | Allowed | Enforces `canManageClassTimetable()` + `validateNonRetroactiveEdit()` |
| `POST /api/v1/classes/[classId]/schedule/exceptions` | `403` | `403` | Assigned class (non-retroactive) | Allowed | Enforces `canManageClassTimetable()` + `validateNonRetroactiveEdit()` |
| `POST /api/v1/classes/[classId]/students` | `403` | `403` | Assigned class | Allowed | Enforces `canManageClassTimetable()` |
| `PATCH /api/v1/classes/[classId]/students/[studentId]` | `403` | `403` | Assigned class | Allowed | Enforces `canManageClassTimetable()` |
| `POST /api/v1/corrections/[correctionId]/resolve` | `403` | Own/co-taught subject | Assigned class | Allowed | Enforces `canResolveCorrection()` |

---

## 4. Boundary Notes Observed in Implementation

- **Single-Institution-Per-Database Deployment Scope:** Each PostgreSQL deployment models one institutional deployment while enforcing explicit `institutionId` scoping across CTE queries (`loadTeacherDashboardSlice`, `loadClassSlice`, session/correction lookups, and cross-institution tests). Multi-class within an institution (`classes` joined by `actor.classId` / `actor.institutionId`) is supported natively.
- **Strict Object-Level Session & Roster Authorization:** Both reading (`GET /api/v1/sessions/[sessionId]`) and initializing (`POST /api/v1/periods/session`) require `canAmendPeriodRecord()` (own/co-taught subject, assigned `class_teacher` of that class, `admin`, or class-scoped `substitute`), blocking unrelated same-class teachers (`403`) and `cr` actors (`403`). `POST /api/v1/classes/[classId]/students` enforces `canManageClassTimetable()` on both `previewOnly: true` CSV dry-runs and actual mutations.
- **Audit Feed Segregation:** `loadClassSlice()` filters `auth.*` audit operations (`auth.login_success`, `auth.logout`, `auth.password_changed`) out of the Class Teacher overview `recentAuditEvents` feed.
