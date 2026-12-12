# Contributing to ACE

Thank you for your interest in contributing to **ACE (Adaptive Campus Ecosystem)**. Please read this guide alongside [GOVERNANCE.md](./GOVERNANCE.md), [MAINTAINERS.md](./MAINTAINERS.md), [SUPPORT.md](./SUPPORT.md), and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) before opening a discussion, issue, or pull request.

---

## 1. Code of Conduct

All project spaces follow [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md). Contributions require respectful, constructive collaboration and strict respect for user and student privacy.

---

## 2. Ways to Contribute

Meaningful contributions extend beyond application code:

- **Bug reports & reproducible issues**
- **Accessibility, mobile usability, and UI review**
- **Academic & educator workflow feedback**
- **Documentation improvements, tutorials, and onboarding guides**
- **Tests, security hardening reviews, and bug fixes**
- **Feature proposals** (use [GitHub Discussions](https://github.com/neeraajm/ace/discussions) for questions, ideas, and major changes before writing large patches; see RFC/ADR guidance in [GOVERNANCE.md](./GOVERNANCE.md))

---

## 3. Development Setup

1. Install **Node.js** 22+ or 24+ and **npm**.
2. Install dependencies from the locked manifest:
   ```bash
   npm --prefix apps/web ci
   ```
3. Copy the environment template cleanly:
   ```bash
   cp apps/web/.env.example apps/web/.env.local
   ```
4. Start the local development server (automatically uses a synthetic `.attendance-dev.json` store when `DATABASE_URL` is unset):
   ```bash
   npm run dev
   ```

See [docs/development/GETTING_STARTED.md](./docs/development/GETTING_STARTED.md) for optional Docker PostgreSQL 18 setup and [docs/development/TESTING.md](./docs/development/TESTING.md) for integration test setup.

---

## 4. Workflow, Branches & Commits

1. Fork or branch from `main` (`main` is branch-protected; direct pushes, deletions, and force-pushes are disabled so every change enters via pull request).
2. Use scoped branch names (`feat/<topic>`, `fix/<topic>`, `docs/<topic>`, `security/<topic>`, `chore/<topic>`).
3. Keep pull requests small and focused where practical.
4. Write concise **[Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/)** subjects (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
5. **Sign off every commit under the Developer Certificate of Origin (`git commit -s`):** see Section 6 below.
6. Ensure branches are up to date with `main` and all required CI, CodeQL, and `DCO` checks pass before merge.

---

## 5. Coding, Verification & Documentation Standards

Follow [docs/development/CODING_STANDARDS.md](./docs/development/CODING_STANDARDS.md) and [AGENTS.md](./AGENTS.md):

- Keep App Router routes and `/api/v1/*` handlers thin; place domain logic cleanly under `apps/web/src/features/*`.
- Preserve strict client/server boundaries (`no-restricted-imports` via ESLint).
- Validate external payloads cleanly with `zod` + bounded request reads (`readBoundedJsonBody`).
- Normalize institutional academic dates and time slots via `schedule-resolver.ts` rather than host-local/raw UTC shortcuts.
- Update relevant `docs/` files, [`apps/web/.env.example`](./apps/web/.env.example), and `## [Unreleased]` in [CHANGELOG.md](./CHANGELOG.md) when changing behavior, schema, config, or APIs.
- **Do not** bump `version` fields inside regular pull requests ([VERSIONING.md](./docs/development/VERSIONING.md), [RELEASING.md](./docs/development/RELEASING.md)).

Run the full verification gate before opening a pull request:

```bash
npm run verify
```

`npm run verify` executes `version:check`, `db:check`, `lint`, `typecheck`, `npm test`, and `build`. When changing persistence, schema, migrations, or security auth logic, also verify `npm run test:pg` against a disposable local PostgreSQL 18 container (`ACE_RUN_PG_INTEGRATION=true`).

---

## 6. Licensing & Developer Certificate of Origin (DCO)

- **Software License:** ACE is licensed under **`AGPL-3.0-only`** ([LICENSE](./LICENSE)).
- **No CLA:** ACE does **not** require a Contributor License Agreement (CLA) or copyright assignment—you retain copyright over your original contributions ([docs/legal/LICENSING.md](./docs/legal/LICENSING.md)).
- **DCO 1.1 Sign-Off Required:** By submitting commits to ACE, you certify that you have the right to submit the contribution under `AGPL-3.0-only` as stated in [DCO](./DCO) (**Developer Certificate of Origin, Version 1.1**).

### How to Sign Off Commits

Use Git's `-s` / `--signoff` flag when creating commits:

```bash
git commit -s -m "fix: tighten calendar month validation bounds"
```

This appends a `Signed-off-by` trailer using your configured Git name and email:

```text
Signed-off-by: Your Real Name <you@example.com>
```

- **Real Name Required for Legal Record:** Use a real, non-anonymous contributor name that matches your DCO certification (pseudonymous initials are discouraged for provenance clarity).
- **Email Privacy Tip:** If you prefer not to publish a personal email address in Git history, configure Git with your GitHub noreply email (`git config user.email "<username>@users.noreply.github.com"` or your numeric GitHub noreply address from GitHub Email Settings).
- **DCO Sign-Off vs. Cryptographic Signing (`-s` vs `-S`):** `-s` (`Signed-off-by:`) is your legal **DCO attestation** (`DCO 1.1`). It is distinct from cryptographic commit signature verification (`git commit -S` using GPG or SSH keys). You may combine both (`git commit -s -S`), while `-s` is what satisfies DCO attribution.
- **Automated Check Status:** Automated **DCO 1.1** enforcement is **active** on pull requests targeting `main` via the `DCO` check (DCO-2 GitHub App), enforced through `Main Branch Protection` alongside required CI checks (`Verify Web App & Tests` and `Verify PostgreSQL Migrations, Schema & Seed`). Every commit in a pull request must carry a valid `Signed-off-by:` trailer.
- Include standard two-line SPDX headers (`SPDX-FileCopyrightText` and `SPDX-License-Identifier: AGPL-3.0-only`) on new first-party source, script, and test files, and preserve all upstream third-party copyright notices.

---

## 7. AI-Assisted Contributions

ACE welcomes responsible use of AI coding assistants to accelerate development, tests, and documentation—provided contributors adhere strictly to the following standards:

1. **Human Accountability:** An identifiable human contributor must review, understand, test, and take full legal and engineering responsibility for every submitted change. AI systems are tools—never authors, maintainers, or decision-makers.
2. **Same Quality, Security & License Bar:** AI-generated code receives zero exemptions from linting, typing, security authorization/CSP checks, regression tests, license compatibility, or code review.
3. **No Confidential Data Submission:** Never paste real institutional student rosters, personal records, live credentials, or private infrastructure secrets into external AI tools without explicit authorization from the data controller.
4. **License Hygiene & Provenance:** Contributors must verify that submitted material can legitimately be contributed under `AGPL-3.0-only` ([DCO](./DCO) clauses (a)–(c)) without copying incompatible third-party code. DCO applies cleanly to the responsible human submitter—do not omit or delegate DCO sign-off to an AI agent identity.
5. **No Unreviewed Bulk Submissions:** Avoid flooding pull requests with unreviewed, speculative, or overly large AI-generated rewrites.
6. **Transparent Disclosure:** Disclose **substantial AI assistance** in the Pull Request template checklist (you do **not** need to expose private chat logs, personal API keys, or full prompts).

---

## 8. Security & Privacy Rules (Strict)

Contributors must **never** include in issues, pull requests, screenshots, logs, or tests:

- Real institutional student or staff names, roll/registration numbers, contact info, or academic records
- Live database URLs, `AUTH_SESSION_SECRET`, API keys, or production credentials
- Local workspace state files (`.attendance-dev.json`, `.env*`)

Report suspected security vulnerabilities strictly through [GitHub Private Vulnerability Reporting](https://github.com/neeraajm/ace/security/advisories/new) as described in [SECURITY.md](./SECURITY.md). For confidential Code of Conduct reports or general project correspondence, email **ACE** at [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com); for public questions and design feedback, join [GitHub Discussions](https://github.com/neeraajm/ace/discussions).
