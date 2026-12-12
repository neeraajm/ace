# Authentication Architecture

ACE implements authentication directly in Node.js with zero third-party identity SaaS dependencies (`apps/web/src/features/auth/`).

---

## 1. Password Storage & Policy

- **Primary Hashing (`hashPassword()` in `features/auth/server/crypto.ts`):** Uses Node.js native `crypto.argon2Sync("argon2id", { nonce: 16-byte salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32 })`, stored as `argon2id$19456$2$1$<base64url-salt>$<base64url-hash>`.
- **Runtime Fallback:** When `crypto.argon2Sync` is unavailable in an older Node build, `hashPassword()` and `verifyPassword()` fall back cleanly to `crypto.scryptSync` (`scrypt$<salt>$<hash>`) verified via constant-time `crypto.timingSafeEqual`.
- **Password Policy (`features/auth/password-policy.ts`):** Enforced both client-side and server-side via `validateNewPassword()`:
  - Minimum `8` characters, maximum `128` characters
  - Must include at least one ASCII letter (`[A-Za-z]`) and one digit (`\d`)
  - Must differ from the current password and match `confirmPassword`

---

## 2. Session Cookie & Signing Format

1. **Token Payload (`signSessionToken()`):**
   ```ts
   {
     userId: string;
     institutionId: string;
     expMs: number;      // Date.now() + 7 days (604,800,000 ms)
     pwTag?: string;     // First 16 base64url chars of HMAC-SHA256(secret, "pw:" + passwordHash)
     jti?: string;       // UUID matching auth_sessions.id
   }
   ```
2. **Signature & Server Tracking:** `base64url(payloadJson) + "." + base64url(HMAC_SHA256(secret, encodedPayload))` verified with `crypto.timingSafeEqual`. Every issued cookie is simultaneously recorded in PostgreSQL `auth_sessions` (storing only its SHA-256 `token_digest` alongside `role_at_issue` and `class_id_at_issue`) or JSON `authSessions`.
3. **Cookie Attributes (`shouldUseSecureCookie()`):**
   - Name: `att_session` (`SESSION_COOKIE_NAME`)
   - `httpOnly: true`, `sameSite: "lax"`, `path: "/"`
   - `secure: true` when `request.nextUrl.protocol === "https:"` or when `ACE_TRUSTED_PROXY_MODE` trusts forwarded headers reporting `x-forwarded-proto === "https"`
   - `maxAge: 604800` (7 days)
4. **Runtime Exposure & Secret Resolution (`resolveRuntimeSecurityProfile()` & `validateConfiguredSessionSecret()`):**
   - `ACE_APP_ENV` (`development` | `preview` | `production`) controls application security posture independently from `ACE_DB_ENV`.
   - In both `preview` and `production` (and whenever `ATTENDANCE_POC_MODE=false`), `AUTH_SESSION_SECRET` must be at least `32` characters, diverse, and non-placeholder; missing or weak secrets fail closed cleanly on `/api/v1/auth/me` and `/api/v1/auth/login`.
   - `validateArgon2Parameters()` rejects malformed/extreme Argon2id cost tuples (`memory` outside `4096..131072`, `passes` outside `1..20`, `parallelism` outside `1..8`), and `verifyDummyPassword()` performs constant-work Argon2id verification on unknown accounts.

---

## 3. Login, Session Validation & Password Rotation

- **Login (`POST /api/v1/auth/login`):** Validates bounded JSON (`readBoundedJsonBody`), validates `AUTH_SESSION_SECRET`, checks distributed PostgreSQL rate limits (`auth_rate_limits`), normalizes `loginIdentifier`, requires `status === "active"`, verifies password hash, clears account / ip+account buckets on success, records `auth.login_success`, issues `jti`-tracked `auth_sessions` row + signed `att_session` cookie (with bounded background pruning of expired/aged sessions).
- **Per-Request Validation (`getAuthenticatedUser()` -> `authenticateSessionToken()`):** Reads `att_session`, verifies signature, expiry, `jti`, `token_digest` match in `auth_sessions`, `revoked_at IS NULL`, active user status, unchanged `role === role_at_issue`, unchanged `classId === class_id_at_issue`, and `pwTag === computePasswordEpochTag(currentUser.passwordHash)`. Updates `last_seen_at` at most once every 6 hours to avoid write amplification on read APIs.
- **Password Change (`POST /api/v1/auth/change-password`):** Rate-limited via PostgreSQL/memory buckets (`8` user / `20` IP per 15 min), verifies current password, atomically re-hashes password, revokes all prior active `auth_sessions` for that user, records `auth.password_changed`, and issues a fresh rotated session cookie.
- **Logout (`POST /api/v1/auth/logout`):** Marks the token's server-side `auth_sessions` row revoked (`revoked_at = NOW(), revoke_reason = 'logout'`) so copied pre-logout cookies fail immediately (`401`), and clears `att_session` (`maxAge: 0`).
- **Automatic Deactivation Revocation:** Setting a student `inactive` (`persistStudentUpdate()`) atomically revokes all active `auth_sessions` for that user in PostgreSQL/JSON.

---

## 4. Rate Limiting, Proxy Trust & Account Provisioning

- **Distributed Login Rate Limiting (`features/auth/server/pg-rate-limit.ts` & `rate-limit.ts`):**
  - Uses a single-round-trip atomic PostgreSQL `INSERT ... ON CONFLICT DO UPDATE` statement over `auth_rate_limits` indexed by keyed HMAC-SHA256 `bucket_key` hashes (never raw IPs or plaintext identifiers).
  - Default 15-minute limits / `300s` cooldown: `6` attempts per `(ip, account)`, `12` per `account` (NAT-resilient even when client IP is shared or absent), and `60` per `ip`.
  - **Fail-Closed Guarantee:** In `ACE_APP_ENV=preview` or `production`, database/limiter unavailability raises `RateLimiterUnavailableError` -> HTTP `503` rather than bypassing authentication limits.
- **Trusted Proxy IP Extraction (`features/auth/server/client-ip.ts`):**
  - `ACE_TRUSTED_PROXY_MODE=none` (default): ignores client-supplied `X-Forwarded-For` / `X-Real-IP` headers so spoofing cannot invent distinct IP buckets.
  - `ACE_TRUSTED_PROXY_MODE=vercel`: trusts `x-vercel-forwarded-for` / `x-real-ip`.
  - `ACE_TRUSTED_PROXY_MODE=reverse_proxy`: walks `X-Forwarded-For` from the rightmost trusted edge hops (`ACE_TRUSTED_PROXY_HOPS`, `1..5`).
- **Provisioning:**
  - Development accounts initialize strictly from synthetic `ACE Demo College` fixtures (`buildDemoWorkspaceState()` via `db:seed:demo` or local JSON dev store).
  - Real institutional deployments onboard accounts via validated JSON datasets (`npm run db:import:institution`) supplying Argon2id/`scrypt` hashes, per-user `initialPassword`, or CLI-generated random temporary passwords (`--generate-temp-passwords`).
  - Class Teachers and Admins can provision additional student accounts via `POST /api/v1/classes/[classId]/students` (single add or CSV roster import with per-user generated temporary credentials when `initialPassword` is omitted). Staff provisioning uses institutional onboarding scripts directly (no public staff creation API endpoint exists yet).

---

## 5. Known Limitations

1. **Password Reset Flow:** There is no self-service email/OTP forgot-password reset flow; authenticated users change their own password in Profile, while forgotten credentials require administrator intervention.
2. **Multi-Factor Authentication (MFA/Passkeys):** Authentication relies on single-factor credentials plus Argon2id + server-revocable HTTP-only sessions and brute-force rate limiting; MFA/SSO is not yet implemented.
3. **JSON-Mode In-Memory Buckets:** When explicitly running local development JSON mode (`ACE_STORAGE_MODE=json`), rate-limit counters stay in process memory (`globalThis.__attendanceRateBuckets`), whereas all `preview` and `production` deployments require PostgreSQL-backed `auth_rate_limits`.
