# Versioning Policy

**ACE (Adaptive Campus Ecosystem)** follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html) with a deliberate pre-`1.0.0` maturity model.

---

## 1. Version Format

Versions use the format `MAJOR.MINOR.PATCH` (and optional SemVer pre-release identifiers such as `-alpha.1` or `-rc.1` when preparing release candidates).

### Pre-`1.0.0` Convention (`0.y.z`, target first official release `v0.1.0`)

ACE is currently under active pre-release development towards its first official release, `v0.1.0`. Public repository launch provides early access to the evolving codebase and does **not** trigger a `v0.1.0` Git tag or official release; canonical package manifests retain `0.1.0` (without a SemVer prerelease suffix unless separately approved by the maintainer), and changes continue accumulating under `## [Unreleased]` in `CHANGELOG.md` until `v0.1.0` is formally released. Any hosted early-access deployment prior to an official release must reference its exact deployed source commit (`NEXT_PUBLIC_SOURCE_CODE_URL`), not an unreleased release tag.

During pre-`1.0.0` development following the initial release:

- **PATCH (`0.y.PATCH`):** Bug fixes, security fixes, documentation fixes, and minor maintenance updates (e.g., `v0.1.1`).
- **MINOR (`0.MINOR.0`):** Meaningful new capabilities, significant UI workflows, structural architectural changes, or breaking changes to pre-stable API/schema contracts (resets `PATCH` to `0`, e.g., `v0.2.0`).
- **MAJOR (`1.0.0`):** Reserved strictly for the first stable public release declaration by the maintainer.

Planned SemVer progression once official releases begin (not a committed delivery schedule):

| Version | Purpose |
|---|---|
| `v0.1.0` | First official public release *(current development target; not yet released or tagged)* |
| `v0.1.1` | First patch release |
| `v0.2.0` | Next meaningful feature release |
| `v0.x.y` | Continued pre-stable development |
| `v1.0.0` | First stable, supported release |

### Post-`1.0.0` Convention

- **PATCH:** Backward-compatible fixes and security patches.
- **MINOR:** Backward-compatible features and documented deprecations (resets `PATCH` to `0`).
- **MAJOR:** Breaking changes to public HTTP API contracts, required configuration contracts, or incompatible schema upgrades (resets `MINOR` and `PATCH` to `0`).

---

## 2. Canonical Version Source & Synchronized Files

The root [`package.json`](../../package.json) `version` field is the **single authoritative product version source**.

The following files must stay strictly synchronized:

1. Root `package.json` (`"version"`)
2. `apps/web/package.json` (`"version"`)
3. `apps/web/package-lock.json` (`"version"` and `packages[""].version`)

At build time, `apps/web/next.config.ts` injects `NEXT_PUBLIC_APP_VERSION` directly from the synchronized `apps/web/package.json` manifest so UI views (`AboutAceDialog`) display the exact built version without hardcoded UI literals.

### Independent Identifiers Preserved Separately

Product version resets and increments apply strictly to product release metadata and never modify independently managed technical identifiers:

- HTTP REST API version prefix (`/api/v1`)
- Drizzle schema migration identifiers, dataset `schemaVersion` (`ace-institution-v1`), and JSON store compatibility tags (`ace-workspace-v1`)
- Session and authentication identifiers (`att_session`, `pwTag`)
- Local storage and offline synchronization identifiers (`attendance-theme`, `ace_attendance_offline_v1`, `ace_timetable_show_breaks_v1`)
- Third-party dependency resolutions and private experimental package versions inside `experiments/`

---

## 3. Pre-Release Development Baseline (`0.1.0` Target)

Prior pre-publication development under the working name *Attendance* reached an internal pre-release version of `0.3.0` without ever publishing a tagged open-source release. Upon rebranding to **ACE (Adaptive Campus Ecosystem)**, the canonical product version was reset cleanly once from `0.3.0` to `0.1.0` under explicit maintainer authorization to establish the clean pre-release baseline targeting ACE's **first official release (`v0.1.0`)**.

Governance rules going forward:

- Initial public repository publication exposes early-access source development under `0.1.0` and `CHANGELOG.md` `[Unreleased]`; it does **not** constitute an official `v0.1.0` release or freeze a release tag. Do not add SemVer prerelease suffixes (such as `-dev` or `-rc.1`) to `package.json` without explicit maintainer approval.
- The `0.3.0` -> `0.1.0` baseline reset is a **one-time exception** establishing the public codebase baseline; no general-purpose version downgrade mechanism exists.
- Once `v0.1.0` is officially tagged and released, all subsequent releases must follow strict forward Semantic Versioning.
- Published version numbers must never be reused, and published release contents remain immutable.
- Individual development tasks and PRs must not increment the product version automatically; notable changes continue accumulating under `## [Unreleased]` in `CHANGELOG.md` until an explicit release is authorized.

---

## 4. Centralized Version Tooling

Use the release scripts under [`scripts/release/`](../../scripts/release/):

```bash
# Verify manifest and lockfile synchronization (runs in CI & npm run verify)
npm run version:check

# Preview or apply SemVer transitions safely (only during authorized releases)
npm run version:patch -- --dry-run
npm run version:patch
npm run version:minor
npm run version:major

# Optional explicit pre-release or custom target via script directly:
node scripts/release/bump-version.mjs 0.2.0-rc.1 --dry-run
```

**Important Rule:** Normal bug fixes, feature PRs, and documentation tasks **must not** increment the project version automatically. Version increments happen only as part of an authorized release ([RELEASING.md](./RELEASING.md)).
