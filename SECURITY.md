# Security Policy

## Supported Versions

**ACE (Adaptive Campus Ecosystem)** is currently under active pre-release development towards its first official release, `v0.1.0`. Initial public repository availability provides early access to the evolving codebase and does **not** publish a `v0.1.0` Git tag, official release, or institutional production certification. Once `v0.1.0` is officially released, security updates apply to the latest released version / active `main` branch (`pre-1.0.0` lifecycle per [VERSIONING.md](./docs/development/VERSIONING.md)).

| Version | Supported | Notes |
|---|---|---|
| `main` / `0.1.0` (`Unreleased`) | Active pre-release development | Early-access codebase targeting `v0.1.0`; security fixes land directly on `main` |
| Older pre-publication drafts | Unsupported | Historical pre-release prototypes are superseded |

---

## Reporting a Vulnerability (Confidential Disclosure)

**Please do not report security vulnerabilities through public GitHub Issues, Discussions, or Pull Requests.**

Publicly disclosing authentication bypasses, session forgery flaws, authorization escapes, credential leaks, or injection bugs puts deploying institutions and student records at immediate risk.

Report suspected security vulnerabilities confidentially using **GitHub Private Vulnerability Reporting** (primary security disclosure channel):

- **Report privately on GitHub:** [https://github.com/neeraajm/ace/security/advisories/new](https://github.com/neeraajm/ace/security/advisories/new) *(or via **Security -> Advisories -> Report a vulnerability** in the [`neeraajm/ace`](https://github.com/neeraajm/ace) repository)*

Private vulnerability reports go directly to the maintainer in a confidential workspace so we can investigate, patch, and coordinate advisory details safely before public disclosure.

*(If you do not have a GitHub account or cannot access the advisory form, email **ACE** at [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com) simply to arrange private disclosure—avoid sending raw credentials, database URIs, or production records in an initial email.)*

When submitting a private report, please include:

- Clear description of the suspected vulnerability, affected endpoint, or module
- Practical impact assessment (e.g., cross-role privilege escalation, cross-class access, CSP/CSRF bypass, secret exposure)
- Step-by-step reproduction instructions or minimal proof of concept strictly against a **local synthetic test environment** (`ACE Demo College`)
- Version (`package.json` / About ACE) and runtime mode configuration (`ACE_APP_ENV`, `ACE_STORAGE_MODE`, `ATTENDANCE_POC_MODE`)

---

## Coordination & Disclosure Expectations

- **Best-Effort Volunteer Triage:** ACE is maintained initially by a solo volunteer Lead Maintainer (**Neeraj M**). We commit to reviewing private reports seriously in good faith without promising binding commercial 24x7 SLA timelines.
- **Coordinated Remediation:** Please allow reasonable time to investigate, patch, verify regression tests, and prepare release/upgrade guidance before publishing advisory details publicly.
- **Researcher Recognition:** Security researchers who follow responsible disclosure may be credited publicly in release notes / advisory credits **only if they explicitly consent** to attribution.

---

## Upstream Software vs. Institutional Deployments

- **Scope Boundary:** This security policy governs vulnerabilities in ACE's **upstream open-source software** (`apps/web/`, database migrations, default configuration guards). It does **not** cover misconfigurations, third-party hosting incidents, leaked operator `.env` secrets, or network incidents on independently operated school or college deployments.
- **No Unauthorized Live Testing:** Do **not** run security scanners, brute-force tests, or exploit attempts against any live preview or institutional ACE deployment without prior written authorization from that deployment's operator. Test strictly against your own local loopback installation.

---

## Distinguishing Security Reports from Other Channels

- **Security vulnerabilities** (auth/session/RBAC bypasses, CSRF/CSP weaknesses, SQL/CSV injection, leaked credentials/secrets): report confidentially via [GitHub Private Vulnerability Reporting](https://github.com/neeraajm/ace/security/advisories/new).
- **Code of Conduct & harassment concerns:** report confidentially under [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) via [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com).
- **Ordinary software defects** (UI alignment bugs, non-security API validation issues, documentation errors, accessibility improvements): file a sanitized [GitHub Issue](https://github.com/neeraajm/ace/issues/new/choose) via [`.github/ISSUE_TEMPLATE/`](./.github/ISSUE_TEMPLATE/).
- **Questions, ideas & general feedback:** start a thread in [GitHub Discussions](https://github.com/neeraajm/ace/discussions) or check [SUPPORT.md](./SUPPORT.md).

---

## Safe Deployment Practices for Administrators

When evaluating or deploying this codebase outside local development (both public **preview** deployments via `ACE_APP_ENV=preview` and institutional **production** deployments via `ACE_APP_ENV=production`):

1. **Decouple Runtime Exposure (`ACE_APP_ENV`) from Database Policy (`ACE_DB_ENV`):** Set `ACE_APP_ENV=preview` on invite-only/staging hosts even when pointing at a development/testing database (`ACE_DB_ENV=development`). Both `preview` and `production` disable demo quick-login helpers, enforce PostgreSQL persistence, enforce fail-closed distributed login rate limits (`auth_rate_limits`), and require strong secrets.
2. **Configure Strong Cryptographic Secrets:** Generate a high-entropy `AUTH_SESSION_SECRET` (`openssl rand -hex 32`; minimum 32 characters and non-placeholder — weak literals or missing values fail closed) and optionally a separate `AUTH_RATE_LIMIT_SECRET` for HMAC-keyed rate-limit bucket digests.
3. **Trusted Proxy & Origin Boundaries:** Keep `ACE_TRUSTED_PROXY_MODE=none` when not behind a trusted reverse proxy so spoofed `X-Forwarded-For` / `X-Forwarded-Host` headers are ignored. Behind Nginx/Caddy set `ACE_TRUSTED_PROXY_MODE=reverse_proxy` alongside `ACE_TRUSTED_PROXY_HOPS` and canonical `ACE_TRUSTED_ORIGINS` (or `vercel` on Vercel).
4. **Enforce HTTPS & Security Headers:** Always terminate TLS/HTTPS in front of Next.js so `att_session` cookies carry `Secure` alongside `HttpOnly` + `SameSite=Lax`, and HSTS (`Strict-Transport-Security`), per-request nonce Content Security Policy, Same-Origin/Fetch-Metadata CSRF guards, and `Cache-Control: no-store` apply cleanly.
5. **Provision Synthetic Preview Data Only:** Invite-only preview branches must use anonymized synthetic user names, student identifiers, and passwords—never copy real student records or institutional credentials into preview environments.
6. **Least-Privilege PostgreSQL Roles & Redaction:** Use a privileged migration role transiently only for `npm run db:migrate`, and run the web application under a dedicated PostgreSQL runtime role restricted to DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) on application tables. Never log raw `Cookie` headers, session tokens, passwords, connection URIs, or `.attendance-dev.json`.
