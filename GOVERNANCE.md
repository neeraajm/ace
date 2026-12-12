# Governance — ACE (Adaptive Campus Ecosystem)

## 1. Project Identity

| Property | Value |
|---|---|
| **Project Name** | ACE |
| **Full Name** | Adaptive Campus Ecosystem |
| **Founder & Initial Lead Maintainer** | Neeraj M (`@neeraajm`) |
| **Repository** | [`neeraajm/ace`](https://github.com/neeraajm/ace) |
| **License** | `AGPL-3.0-only` ([LICENSE](./LICENSE)) |
| **Current Target Baseline** | `0.1.0` *(pre-release; targeting first official release `v0.1.0`)* |
| **Current Governance Phase** | Founder-led, designed to transition to community governance |
| **Organizational Status** | Independent open-source project |

ACE is not owned, operated, affiliated with, or maintained by any educational institution, vendor, or commercial organization. Any institutional deployment operates independently on its own infrastructure and database.

---

## 2. Founding Governance Principle

> ACE is founded with the intention of becoming a self-sustaining, community-governed open-source project. Its long-term existence, development and educational mission must not depend on any single individual, including its founder.

- **Founder Recognition vs. Ongoing Authority:** Neeraj M retains permanent historical recognition as ACE's founder. Once independent community governance is established, the founder will hold **no** permanent special voting rights, unilateral veto powers, reserved leadership seats, or automatic authority over the project. Any ongoing decision-making role exercised by the founder after transition must arise solely through the same community processes applicable to any other contributor or maintainer.

---

## 3. Core Project Principles

1. **Education First:** ACE exists to improve academic operations and educational experiences. Product decisions prioritize meaningful educational outcomes over engagement metrics or unnecessary technical complexity.
2. **Adaptive by Design:** ACE adapts to varied institutional structures, academic calendars, naming conventions, and classroom policies without forcing institutions to reorganize around rigid software assumptions.
3. **Simplicity by Default:** Complexity enters only where genuinely warranted; small departments and colleges should not navigate controls needed only by large organizations.
4. **Meaningful Technology:** Technology is adopted because it solves a real operational problem reliably, not for novelty.
5. **Privacy and Security by Design:** Academic and student records require conservative stewardship. Explicit authorization, minimal data collection, fail-closed security defaults, and safe credential handling are non-negotiable baseline expectations.
6. **Institutional Autonomy:** Deploying institutions retain full control over their hosting environment, configuration, user provisioning, and records.
7. **Open-Source Commitment:** Preserve the software freedoms granted by GNU AGPL v3.0 (`AGPL-3.0-only`)—inspection, study, modification, independent deployment, and redistribution.
8. **No Artificial Lock-In:** Avoid proprietary data formats, mandatory external SaaS accounts, or commercial barriers that prevent institutions from inspecting, migrating, or self-maintaining their installations.
9. **Sustainable Community:** Build clear documentation, engineering norms, and shared stewardship so ACE never depends permanently on any single person.

---

## 4. Evolution of Governance

ACE intentionally keeps early-stage processes lightweight while planning for three clear governance stages:

### Phase I — Founder-Led Governance *(Current)*

Currently, **Neeraj M (`@neeraajm`)** serves as Founder and Lead Maintainer (sole human maintainer initially; see [MAINTAINERS.md](./MAINTAINERS.md)). Responsibilities include:

- Setting product direction and preserving architectural coherence
- Reviewing issues, proposals, and pull requests
- Managing verified releases ([RELEASING.md](./docs/development/RELEASING.md))
- Coordinating confidential vulnerability disclosure ([SECURITY.md](./SECURITY.md))
- Maintaining testing, documentation, privacy, and licensing standards
- Onboarding trusted maintainers as sustained contributors emerge

During Phase I, final upstream decision authority rests with the Lead Maintainer. Transparent public discussion and constructive disagreement are welcomed from day one.

### Phase II — Shared Maintainership

As trusted contributors build sustained track records of careful engineering, documentation, security awareness, accessibility, testing, design, or institutional feedback, maintainership responsibilities will be delegated progressively across areas such as:

- Feature module stewardship and code review
- Documentation and onboarding guides
- Accessibility, internationalization, and usability quality
- Release verification and changelog stewardship
- Security triage and privacy review
- Community moderation and issue triage

Authority is earned through sustained contribution, sound judgment, trustworthiness, and willingness to take responsibility—never arbitrary commit-count quotas. Non-code contributions (education workflows, accessibility testing, documentation, translations, bug triage) carry equal standing when recognizing active contributors.

### Phase III — Independent Community Governance

Once ACE reaches sufficient maturity with an active multi-maintainer community, governance transitions from founder leadership to a representative community structure (such as a steering council or maintainer body). That future structure must establish:

- Transparent selection and term/rotation or succession mechanisms
- Clearly defined authority and accountability
- Fair, humane removal and replacement procedures
- Conflict-of-interest disclosure and recusal rules
- Open community participation and distributed administrative control
- Written decision-making procedures

Specific council sizes, election cadences, voting quorums, and eligibility rules are **intentionally left undefined** today so they are designed collaboratively with the contributor community that earns stewardship of ACE. No steering council exists during pre-release development.

---

## 5. Transition & Succession

### Qualitative Indicators of Readiness

ACE is ready to expand toward shared or independent governance when multiple qualitative conditions hold:

- Several trusted, consistently active maintainers participate across unrelated parts of the project
- Contributions, security reviews, and releases can run reliably without single-person bottlenecks
- Architecture, database migration, and release operations are thoroughly documented
- Security incident handling no longer relies on one individual's personal inbox or credentials
- Meaningful institutional and external contributor feedback informs changes
- Core infrastructure avoids single-person account lock-in

Transition must transfer genuine decision-making and administrative authority rather than creating purely advisory titles. Over time, upstream assets intended for community stewardship—including repository ownership, organization administration, release automation, documentation domains, official community channels, and project brand assets—may be transferred into community-controlled structures free of shared credential shortcuts. *(No external organization or domain transfer is performed prior to the official `v0.1.0` release.)*

### Interim Succession Procedure

If the Founder / Lead Maintainer steps down voluntarily or becomes unexpectedly unavailable for an extended period before Phase II/III transition is complete:

1. Any active co-maintainers appointed during Phase II (if any exist) coordinate continuity for critical security fixes and maintenance, consulting trusted active contributors.
2. If no co-maintainer has yet been appointed (current Phase I state), downstream users and contributors retain unconditional rights under `AGPL-3.0-only` and [DCO](./DCO) to fork and continue maintaining ACE publicly.
3. Prior to transferring administrative control to successors or a future community body, the outgoing maintainer (or designated transition steward) documents release access, security contacts, and repository settings cleanly without relying on shared passwords.

---

## 6. Community Roles

| Role | Scope & Recognition |
|---|---|
| **Community Member** | Students, educators, administrators, and observers participating in discussions, reporting bugs, and sharing institutional feedback |
| **Contributor** | Anyone contributing code, fixes, tests, documentation, UI/UX accessibility review, translations, or domain expertise |
| **Maintainer** | Trusted contributor granted review, merge, or subsystem stewardship responsibilities in a project area *(none appointed yet beyond the Lead Maintainer)* |
| **Lead Maintainer** | Current overall project coordination, triage, and release oversight (**Neeraj M**) |
| **Steering Council Member** | *Conceptual future role (Phase III)* — community governance and strategic direction |
| **Founder** | Permanent historical recognition for initiating ACE (**Neeraj M**) |

AI coding agents and automated bots are tools used by human contributors—they are never maintainers, accountable authors, or governance authorities.

---

## 7. Decision-Making & Proposals

ACE follows a **consensus-first**, proportionate approach:

| Change / Decision | Expected Process |
|---|---|
| Minor bug fix or typo | Pull request + maintainer review |
| Small enhancement | Issue or GitHub Discussion + pull request |
| Major feature | Public proposal in GitHub Discussions prior to implementation |
| Architectural or schema direction | Lightweight RFC / ADR following existing ADR conventions (`NNNN-short-title.md`) |
| Breaking API, schema, or config change | Migration impact review, deprecation notice, and `CHANGELOG.md` entry |
| Security or privacy vulnerability | Private coordinated disclosure via [SECURITY.md](./SECURITY.md) |
| Release publication | Authorized release maintainer following [RELEASING.md](./docs/development/RELEASING.md) |
| Governance policy update | Transparent community discussion and documented maintainer/community approval |

During Phase I, final upstream authority sits with the Lead Maintainer; once community governance takes effect, formal voting or consensus rules adopted by that community govern deadlocks. Significant public decisions record rationale in the issue, pull request, or ADR/RFC. Security and Code of Conduct investigations remain confidential whenever public exposure would risk user safety or student privacy.

### Lightweight RFC & ADR Process

Formal proposals (RFCs) are required **only** for major new capabilities, public API changes, incompatible database migrations, security architecture changes, or governance updates—never for ordinary UI refinements, documentation fixes, or small bug patches. An RFC typically covers:

- Problem statement & motivation
- Proposed design and alternatives considered
- User/institutional workflow impact
- Security, authorization, and student privacy impact
- Backwards compatibility & migration plan
- Unresolved questions

Accepted long-lived technical decisions are preserved as concise Architecture Decision Records (ADRs) under `docs/architecture/adr/`.

---

## 8. Release Governance

Release authority follows [docs/development/VERSIONING.md](./docs/development/VERSIONING.md) and [docs/development/RELEASING.md](./docs/development/RELEASING.md):

- Canonical product SemVer (`v0.1.0` baseline) stays strictly synchronized in root `package.json`, `apps/web/package.json`, and `apps/web/package-lock.json` via `scripts/release/`.
- Source commits to `main`, tagged GitHub releases (`vX.Y.Z`), public preview environments (`ACE_APP_ENV=preview`), and institutional production upgrades (`ACE_APP_ENV=production`) are operated as distinct stages.
- New upstream releases never force autonomous institutional deployments to auto-upgrade; deployers review `CHANGELOG.md` and run explicit audited migrations (`npm run db:migrate`).
- All release procedures remain documented so continuity never depends on unwritten maintainer habits.

---

## 9. Commercial Independence

- ACE is licensed under **`AGPL-3.0-only`**, which permits commercial use, independent self-hosting, and third-party consulting or managed hosting services so long as all license terms—especially Corresponding Source availability under GNU AGPL v3.0 Section 13—are fulfilled ([docs/legal/LICENSING.md](./docs/legal/LICENSING.md)).
- The founder or external organizations may independently offer optional support or managed hosting services around ACE in the future. No deploying institution is required to purchase external services, and commercial sponsorships or hosting providers receive **zero** special governance votes, roadmap vetoes, or automatic maintainer seats.
- Future commercial entities, if any are ever formed, remain organizationally separate from upstream ACE governance, and relevant financial or deployment conflicts of interest must be disclosed in governance or review discussions.

---

## 10. Community Channels & Repository Governance

Public collaboration for [`neeraajm/ace`](https://github.com/neeraajm/ace) uses dedicated GitHub and official project contact channels so community, technical, conduct, and security matters stay clearly separated:

| Purpose | Official Channel |
|---|---|
| Bug reports, doc errors, UX feedback | [GitHub Issues](https://github.com/neeraajm/ace/issues/new/choose) ([templates](./.github/ISSUE_TEMPLATE/)) |
| Feature proposals, Q&A, announcements | [GitHub Discussions](https://github.com/neeraajm/ace/discussions) |
| Code & documentation contributions | [Pull Requests](https://github.com/neeraajm/ace/pulls) ([template](./.github/PULL_REQUEST_TEMPLATE.md)) |
| Architecture proposals | RFC threads in [GitHub Discussions](https://github.com/neeraajm/ace/discussions) & `docs/architecture/adr/` |
| Security vulnerabilities | [GitHub Private Vulnerability Reporting](https://github.com/neeraajm/ace/security/advisories/new) ([SECURITY.md](./SECURITY.md)) |
| Code of Conduct & general correspondence | **ACE** — [`adaptivecampus@gmail.com`](mailto:adaptivecampus@gmail.com) ([CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md), [SUPPORT.md](./SUPPORT.md)) |
| Software releases | GitHub Releases ([RELEASING.md](./docs/development/RELEASING.md)) |

On GitHub, **Issues**, **Discussions**, **Private Vulnerability Reporting**, Dependabot security/version updates, CodeQL analysis, automatic deletion of merged head branches, and CI verification workflows (`Verify Web App & Tests` and `Verify PostgreSQL Migrations, Schema & Seed` in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) are active. The default branch (`main`) is protected by an active GitHub ruleset (**Main Branch Protection**) that blocks direct pushes, branch deletion, and force-pushes; requires pull requests with strict up-to-date branch currency, resolved review conversations, and passing **`Verify Web App & Tests`**, **`Verify PostgreSQL Migrations, Schema & Seed`**, and **`DCO`** (`DCO-2`) status checks. During Phase I solo-maintainer operation, the ruleset sets minimum approving reviews to `0` (`require_code_owner_review` off) while requiring extra approval for unattributed changes, and [`.github/CODEOWNERS`](./.github/CODEOWNERS) identifies review ownership cleanly ahead of Phase II multi-maintainer review gates.
