# Institutional Onboarding Guide

**ACE (Adaptive Campus Ecosystem)** separates public application software from institution-specific academic structure, identities, schedules, and credentials. Each deploying institution runs an independent database configured through a validated JSON dataset or custom provisioning pipeline.

> **Golden Rule:** Never place real student lists, faculty rosters, registration IDs, or institutional credentials into source files, `apps/web/.attendance-dev.json`, or Git commits.

> **Timezone Configuration:** `institution.timezone` is mandatory and must be a canonical IANA timezone identifier (for example `Asia/Kolkata`, `Pacific/Honolulu`, `America/New_York`, or `UTC`; fixed numeric offsets such as `+05:30` are rejected). Live schedules, calendar bounds, student enrollment effective dates, and default session edit lock cutoffs resolve dynamically in the configured institutional timezone across DST transitions.

---

## 1. Deployment Persistence Setup

In any institutional deployment:

1. Provision a dedicated PostgreSQL 16+ database (self-hosted or managed TLS Postgres).
2. Configure mandatory production environment variables:
   - `ACE_STORAGE_MODE=postgres`
   - `DATABASE_URL=<pooled TLS connection URI>`
   - `DATABASE_URL_UNPOOLED=<direct TLS connection URI>` *(if using separate pooled/direct hosts)*
   - `ACE_DB_ENV=production`
   - `ATTENDANCE_POC_MODE=false`
   - `AUTH_SESSION_SECRET=<32+ byte random hex string>`
   - `NEXT_PUBLIC_SOURCE_CODE_URL=https://<public-source-url>`
3. Apply the committed Drizzle SQL migrations against the empty production database using the direct/unpooled connection (`ACE_STORAGE_MODE=postgres ACE_DB_ENV=production ACE_ALLOW_PROD_MIGRATION=YES npm run db:migrate` — never `db:push`).

---

## 2. Prepare Your Institutional Dataset (`ace-institution-v1`)

Create a private JSON file **outside** the repository workspace (for example in a `0700`-protected administration folder) matching `InstitutionDatasetSchema` (`apps/web/src/server/datasets/institution-dataset-schema.ts`):

```json
{
  "schemaVersion": "ace-institution-v1",
  "institution": {
    "code": "INST-01",
    "name": "Example Institute of Technology",
    "shortName": "EIT",
    "timezone": "Asia/Kolkata",
    "activePolicyVersion": 1,
    "config": {
      "requiredAttendancePercent": 75,
      "warningMarginPercent": 5,
      "studentIdentifierLabel": "Registration ID",
      "academicYearLabel": "2026–27"
    }
  },
  "classes": [
    {
      "code": "CS-2026-S1",
      "displayCode": "101",
      "name": "B.Sc. Computer Science (Sem 1)",
      "department": "Computer Science",
      "program": "B.Sc. Computer Science",
      "semesterLabel": "Semester 1",
      "batchLabel": "Batch of 2026",
      "classTeacherLoginIdentifier": "faculty.lead"
    }
  ],
  "staff": [
    {
      "loginIdentifier": "admin.office",
      "displayName": "Dr. Admin Name",
      "role": "admin",
      "initialPassword": "<strong-unique-password>"
    },
    {
      "loginIdentifier": "faculty.lead",
      "displayName": "Prof. Faculty Lead",
      "role": "class_teacher",
      "classCode": "CS-2026-S1",
      "initialPassword": "<strong-unique-password>"
    }
  ],
  "subjects": [
    {
      "code": "CS101",
      "name": "Introduction to Programming",
      "shortLabel": "PROGRAMMING",
      "slotGroup": "CORE",
      "teacherLoginIdentifiers": ["faculty.lead"]
    }
  ],
  "timetableRules": [
    {
      "classCode": "CS-2026-S1",
      "dayOfWeek": 1,
      "periodSeq": 1,
      "slotLabel": "CORE",
      "subjectCode": "CS101",
      "teacherLoginIdentifier": "faculty.lead",
      "startLocalTime": "09:30",
      "endLocalTime": "10:30",
      "effectiveFrom": "2026-07-01",
      "effectiveTo": null,
      "version": 1
    }
  ],
  "students": [
    {
      "classCode": "CS-2026-S1",
      "rollNo": 1,
      "studentCode": "REG-2026-001",
      "loginIdentifier": "reg-2026-001",
      "displayName": "Student Full Name",
      "enrolledSubjectCodes": ["CS101"],
      "enrollmentStatus": "active",
      "initialPassword": "<strong-unique-password>"
    }
  ],
  "calendarExceptions": []
}
```

### Password Provisioning Options

Every staff and student account must be provisioned securely—institutional import **never** falls back to any shared demo password:

1. **Pre-hashed passwords (`passwordHash`):** Supply existing Argon2id or scrypt password hashes exported from an institutional identity source.
2. **Per-user initial passwords (`initialPassword`):** Supply unique strong passwords (`>= 8` characters containing letters and numbers), hashed immediately with Argon2id inside the importer.
3. **CLI-generated random temporary passwords (`--generate-temp-passwords --out-credentials <private-path>`):** Omit `initialPassword` / `passwordHash` in the input file and let the importer generate cryptographically random per-user temporary passwords written with `0600` permissions strictly outside the repository directory. Distribute these securely to users and ask them to change passwords in Profile settings.

---

## 3. Validate Offline Before Touching the Database

Run the offline Zod & cross-reference validator (`db:validate:institution`). This never connects to any database:

```bash
npm run db:validate:institution -- /path/to/private/institution.json
```

If generating per-user temporary passwords during import, preview validation with `--generate-temp-passwords`:

```bash
npm run db:validate:institution -- /path/to/private/institution.json --generate-temp-passwords
```

Validation checks:
- Exact schema compliance (`ace-institution-v1`) and valid IANA timezone
- Unique class codes, unique user `loginIdentifier`s across staff & students, unique `studentCode`s, unique active `rollNo` per class
- All `classTeacherLoginIdentifier`, `teacherLoginIdentifiers`, `enrolledSubjectCodes`, and `timetableRules` references resolve cleanly
- Strict `endLocalTime > startLocalTime` and `effectiveTo >= effectiveFrom` constraints
- Password policy conformance for every supplied account

---

## 4. Authorized Atomic Import into Production PostgreSQL

> **Environment Isolation & Preview Anonymization Safeguard:** `db:import:institution` runs `verifyLiveDatabaseTarget("institutional_import")` and strictly **refuses** to import into development databases (`ACE_DB_ENV=development`) or non-empty institutions. Use `db:seed:demo` solely for synthetic development environments, and `db:import:institution` solely for empty authorized institutional PostgreSQL databases. If creating an early-access **preview** branch (`ACE_APP_ENV=preview` + `ACE_DB_ENV=development`), transform/anonymize every student name, staff name, `studentCode`, `loginIdentifier`, and password into synthetic aliases beforehand — never upload real institutional personal records onto preview branches.

Run from a secure administrator shell with transient production credentials:

```bash
ACE_STORAGE_MODE=postgres \
ACE_DB_ENV=production \
ACE_ALLOW_INSTITUTIONAL_IMPORT=YES \
DATABASE_URL="postgresql://USER:PASS@HOST/DB?sslmode=require" \
npm run db:import:institution -- /path/to/private/institution.json
```

Or with generated temporary credentials saved strictly outside the repository (`0600` file):

```bash
ACE_STORAGE_MODE=postgres \
ACE_DB_ENV=production \
ACE_ALLOW_INSTITUTIONAL_IMPORT=YES \
DATABASE_URL="postgresql://USER:PASS@HOST/DB?sslmode=require" \
npm run db:import:institution -- /path/to/private/institution.json \
  --generate-temp-passwords \
  --out-credentials "$HOME/.local/share/ace-private/initial-credentials.json"
```

Once credentials are delivered to users, securely delete the temporary output file.

---

## 5. Post-Import Verification Checklist

1. Query `GET /api/v1/health` and `GET /api/v1/health/ready` and confirm:
   - `"ok": true` and `"ready": true`
   - `"mode": "official"`
   - `"storageMode": "postgres"`
   - `"databaseConfigured": true`
   - `"checks": { "config": "valid", "connection": "up", "schema": "initialized", "migrations": "up_to_date", "dataset": "initialized" }`
   - `"sourceCodeConfigured": true` on `/api/v1/health`
2. Open `/login` and confirm zero quick-access demo accounts or demo hints appear.
3. Verify login for a class teacher, subject teacher, and student account, and confirm `/student` Profile displays the configured institutional `studentIdentifierLabel` and class context.
