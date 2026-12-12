## Summary

Describe what changed and why.

## Related Issue or Proposal

- Closes #

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Refactor / architectural update (`refactor`)
- [ ] Documentation update (`docs`)
- [ ] Security / privacy improvement (`security`)
- [ ] CI / tooling / maintenance (`chore`)

## Verification Performed

- [ ] `npm run verify` passed (`version:check`, `db:check`, `lint`, `typecheck`, `npm test`, `build`)
- [ ] `npm run test:pg` passed against disposable PostgreSQL 18 *(required for DB, migration, auth, or RBAC changes)*

## Security & Privacy Impact

- [ ] Reviewed authorization scoping, session/CSRF/CSP behavior, input bounds, and error responses
- [ ] Confirmed zero credentials, `.env*` secrets, real student names/IDs, institutional rosters, or unredacted screenshots included

## Database Migration Impact

- [ ] No schema or migration changes
- [ ] Schema change uses additive forward migration under `apps/web/drizzle/`, passes `npm run db:check`, and leaves prior migrations unmodified

## Documentation & Changelog

- [ ] Updated affected documentation (`docs/`, `README.md`, `apps/web/.env.example`)
- [ ] Updated `## [Unreleased]` in `CHANGELOG.md` (without bumping product `version` in feature/fix PRs)

## Breaking Changes

- [ ] No breaking API, configuration, or migration changes *(or document upgrade/migration impact clearly below)*

## AI Assistance & Provenance (DCO 1.1)

- [ ] **Substantial AI assistance used:** Yes / No *(indicate if AI tools generated significant portions of code, tests, or docs; private prompts/chat histories are not required)*
- [ ] A human contributor personally reviewed, tested, and takes full responsibility for all changes
- [ ] Commits are signed off (`git commit -s` / `Signed-off-by:`) certifying [DCO 1.1](../DCO) under `AGPL-3.0-only`
- [ ] Preserved upstream copyright/third-party notices, included SPDX headers on new first-party source files, and added zero imports referencing `internal/` or `experiments/`
