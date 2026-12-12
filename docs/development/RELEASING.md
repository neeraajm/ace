# Release Policy

Creating a release is a deliberate maintainer action performed only when release scope, verification, documentation, and security readiness are approved. AI contributors and pull requests **must not** increment versions, create release tags, or publish releases automatically.

---

## 1. Public Repository Publication vs. Official Release (`v0.1.0`)

**Repository launch is distinct from an official software release.** ACE's public repository provides early access to an actively evolving pre-release codebase developing towards its first official release, `v0.1.0`:

- **Public repository launch (pre-release):** Publishes the reviewed, DCO-signed codebase and documentation under `AGPL-3.0-only`, configures CI/repository protections, and preserves `0.1.0` cleanly in `package.json` (with no SemVer prerelease suffix unless separately approved) and `[Unreleased]` in `CHANGELOG.md`. It explicitly does **not** create a `v0.1.0` Git tag, GitHub Release, release archive, dated changelog entry, or institutional production declaration.
- **Corresponding Source for pre-release hosted deployments:** Any hosted early-access or preview deployment running before `v0.1.0` is officially released must set `NEXT_PUBLIC_SOURCE_CODE_URL` to its exact deployed Git commit URL (for example, `https://github.com/neeraajm/ace/commit/<commit-sha>`), never to a nonexistent `v0.1.0` tag.
- **First official release (`v0.1.0`) and later:** Executed only via explicit maintainer authorization using Section 2 below once early-access polish, stabilization, and release verification are complete.

---

## 2. Authorized Release Procedure

Execute the following 14 steps in order:

1. **Complete & review release scope:** Confirm all intended issues/PRs on `main` are merged and stable.
2. **Determine version increment:** For pre-release codebase -> first official release `v0.1.0`, finalize existing canonical `0.1.0` metadata; for subsequent releases, choose `patch`, `minor`, `major`, or pre-release target following [VERSIONING.md](./VERSIONING.md).
3. **Review `[Unreleased]` changelog:** Verify every user-facing, API, config, and security entry under `## [Unreleased]` in [`CHANGELOG.md`](../../CHANGELOG.md).
4. **Synchronize version metadata:** Run `npm run version:check` for `0.1.0` (or `npm run version:patch -- --dry-run` / `minor` / `major` for subsequent releases, then apply cleanly). Note the scripts update manifests only—they never create Git commits or tags.
5. **Finalize release changelog entry:** Move entries from `## [Unreleased]` into `## [X.Y.Z] - YYYY-MM-DD` and reset an empty `## [Unreleased]` section above it.
6. **Update affected documentation:** Confirm version labels, pre-release disclaimers, and migration/upgrade notes across `README.md` and `docs/` accurately reflect the released version.
7. **Review configuration & database migrations:** Inspect any changes to `apps/web/src/db/schema.ts`, `apps/web/drizzle/`, `drizzle.config.ts`, or `apps/web/.env.example`, ensuring database upgrade instructions and expand-and-contract compatibility notes are clear.
8. **Run comprehensive verification:** Run `npm run verify` (`version:check`, `db:check`, `lint`, `typecheck`, `test`, `build`), `npm run db:validate:institution`, and disposable PostgreSQL `db:migrate` & `db:seed:demo` checks (`npm run test:pg`) when schema or seed logic changed.
9. **Perform licensing, security & privacy checks:** Confirm `LICENSE` (`AGPL-3.0-only`), `THIRD_PARTY_NOTICES.md`, `licenses/third-party/`, and SPDX headers remain intact, and confirm no `.env*`, credentials, real institutional PII, or `internal/`/`experiments/` paths exist in `git status` / diffs.
10. **Obtain explicit maintainer approval:** Confirm sign-off from the project maintainer (**Neeraj M**).
11. **Create DCO-signed release commit & annotated tag:**
    ```bash
    git commit -s -m "chore(release): vX.Y.Z"
    git tag -a vX.Y.Z -m "ACE vX.Y.Z"
    ```
12. **Publish GitHub release:** Push commit and tag cleanly (`git push origin main vX.Y.Z`) and publish GitHub Release notes matching `CHANGELOG.md`.
13. **Deploy (if authorized):** Take a pre-migration backup (`pg_dump`), apply reviewed migrations cleanly (`ACE_ALLOW_PROD_MIGRATION=YES npm run db:migrate`), deploy the compatible build, and confirm `/api/v1/health` + `/api/v1/health/ready`.
14. **Post-deployment verification:** Verify production authentication, `ATTENDANCE_POC_MODE=false`, `NEXT_PUBLIC_SOURCE_CODE_URL` Corresponding Source link accessibility, readiness (`ready: true`, `migrations: "up_to_date"`), and displayed version in Profile -> About ACE.

---

## 3. Tagging & Immutability Rules

- `v0.1.0` will be ACE's first official release tag once separately authorized; until then, no `v0.1.0` tag exists, and all post-`v0.1.0` releases advance monotonically.
- Git release tags strictly use `vMAJOR.MINOR.PATCH` (e.g., `v0.1.0`, `v0.1.1`, `v0.2.0`, `v1.0.0`).
- **Never** move, delete, or overwrite a previously published tag or reuse a published version number; issue a subsequent patch version instead (`X.Y.(Z+1)`).

---

## 4. Upgrade & Rollback Notes

- Published SQL migrations in `apps/web/drizzle/` are **immutable**. Schema changes evolve forward using expand-and-contract migrations reviewed via `npm run db:check` and applied via `npm run db:migrate` (never `db:push` in production).
- Before upgrading a production database, always take a full PostgreSQL dump (`pg_dump`) per [BACKUP_RESTORE.md](../deployment/BACKUP_RESTORE.md). Rolling back web application code does **not** reverse applied DDL; recover incompatible schema failures either via a forward corrective migration or restoring the verified pre-upgrade database backup.
