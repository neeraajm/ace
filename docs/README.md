# ACE Documentation

Welcome to the official documentation for **ACE (Adaptive Campus Ecosystem)**, an open-source Next.js PWA for 1-tap default-present classroom roll call, Class Teacher oversight, and Student Portal tracking.

---

## Architecture

- [System Overview](./architecture/OVERVIEW.md) — Modular monolith layers, request lifecycle, client/server boundaries, and deployment topology
- [Database Architecture](./architecture/DATABASE.md) — Drizzle ORM schema, PostgreSQL tables, indexes, seeding, and explicit local JSON development mode
- [REST API Reference](./architecture/API.md) — All implemented `/api/v1` endpoints, request validation schemas, responses, and error codes
- [Authentication](./architecture/AUTHENTICATION.md) — Argon2id/`scrypt` password hashing, signed HTTP-only cookies, password rotation, and rate limits
- [Authorization](./architecture/AUTHORIZATION.md) — Implemented user roles, class/subject scoping, and endpoint permission matrix

## Development

- [Getting Started](./development/GETTING_STARTED.md) — Fresh environment installation and startup
- [Configuration](./development/CONFIGURATION.md) — Supported environment variables and safe placeholders
- [Testing](./development/TESTING.md) — Automated unit/service tests, verification checks, and known gaps
- [Coding Standards](./development/CODING_STANDARDS.md) — Module conventions, ESLint boundaries, validation, and timezone rules
- [Versioning Policy](./development/VERSIONING.md) — Pre-1.0 Semantic Versioning rules and canonical manifest synchronization
- [Release Policy](./development/RELEASING.md) — Authorized release checklist, changelog finalization, and rollback notes

## Deployment

- [Deployment Overview](./deployment/OVERVIEW.md) — Hosting options, prerequisites, and production readiness checks
- [Institutional Onboarding](./deployment/INSTITUTIONAL_ONBOARDING.md) — Preparing, validating (`db:validate:institution`), and importing (`db:import:institution`) real institution datasets securely
- [Self-Hosting Guide](./deployment/SELF_HOSTING.md) — Docker Compose PostgreSQL infrastructure + Node.js runtime deployment
- [Cloud Hosting Guide](./deployment/CLOUD_HOSTING.md) — Vercel Hobby & Neon Postgres compatibility notes
- [Backup & Restore](./deployment/BACKUP_RESTORE.md) — Recommended PostgreSQL & local JSON backup/recovery procedures
- [Troubleshooting](./deployment/TROUBLESHOOTING.md) — Verified setup, database, font, and runtime troubleshooting tips

## User Guides

- [Student Guide](./guides/STUDENT_GUIDE.md) — Home live card, Today tiles, Calendar, Timetable, Stats, Profile, and corrections
- [Teacher Guide](./guides/TEACHER_GUIDE.md) — Scheduled periods, 6-column roll grid, offline sync queue, confirm vs. amend workflows
- [Class Teacher Guide](./guides/CLASS_TEACHER_GUIDE.md) — Cross-teacher oversight, effective-dated timetables, exceptions, roster CSV import, corrections, and exports

## Design & Branding

- [Design System](./design/DESIGN_SYSTEM.md) — Zalando Sans Expanded tokens, monochrome palette, light/dark themes, and motion
- [Brand Assets & Usage](./design/BRAND_ASSETS.md) — Keystone Apex Triad geometry, `ACE` / `Adaptive Campus Ecosystem` lockups, PWA icons, and generation scripts
- [Screenshot Gallery](./screenshots/README.md) — Verified `v0.1.0` interface captures across Student, Teacher, Class Teacher, and Login flows on synthetic `ACE Demo College` data
- [Accessibility](./design/ACCESSIBILITY.md) — Implemented keyboard/ARIA/reduced-motion behavior and known limitations

## Governance, Legal & Licensing

- [Governance Model](../GOVERNANCE.md) — Founder-led Phase I structure, core principles, community governance transition, succession, and commercial independence
- [Maintainers](../MAINTAINERS.md) — Current human maintainer (`@neeraajm`), stewardship responsibilities, and AI non-authorship rule
- [Contributing & DCO 1.1](../CONTRIBUTING.md) — Development workflow, [DCO 1.1](../DCO) `Signed-off-by` requirement, AI-assisted contribution rules, and [Code of Conduct](../CODE_OF_CONDUCT.md)
- [Support & Community Channels](../SUPPORT.md) — [GitHub Discussions](https://github.com/neeraajm/ace/discussions), issue reporting, and official project contact (`adaptivecampus@gmail.com`)
- [Agent Instructions](../AGENTS.md) — Canonical AI coding assistant rules (referenced cleanly by [CLAUDE.md](../CLAUDE.md))
- [Security & Privacy Policies](../SECURITY.md) — Confidential vulnerability reporting and [technical privacy model](../PRIVACY.md)
- [Licensing Guide](./legal/LICENSING.md) — Plain-language overview of ACE's `AGPL-3.0-only` license, Section 13 network deployment rules, third-party fonts/dependencies, and privacy boundaries
- [License (`AGPL-3.0-only`)](../LICENSE) — Authoritative full GNU Affero General Public License v3.0 text
- [Third-Party Notices](../THIRD_PARTY_NOTICES.md) — Software, icon, build-tool, and `Zalando Sans Expanded` (`OFL-1.1`) attributions and notices
