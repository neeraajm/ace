# Licensing Guide — ACE (Adaptive Campus Ecosystem)

> **Explanatory Notice:** This guide summarizes ACE's open-source licensing model in plain language. It does **not** modify, replace, or supersede the authoritative license text in [`LICENSE`](../../LICENSE) and does not constitute legal advice. If any conflict appears, [`LICENSE`](../../LICENSE) governs.

---

## 1. License & Ownership

- **License:** GNU Affero General Public License, version 3.0 (**`AGPL-3.0-only`** — strictly version 3.0; not `AGPL-3.0-or-later`)
- **Authoritative Text:** [`LICENSE`](../../LICENSE) (verified verbatim against `https://www.gnu.org/licenses/agpl-3.0.txt`)
- **Copyright Holder (Original First-Party Material):** `Neeraj M` (`Copyright (C) 2026 Neeraj M`)
- **Project Status:** Independent open-source project created and maintained by Neeraj M.

---

## 2. Philosophy

ACE is licensed under `AGPL-3.0-only` because educational infrastructure should remain inspectable, auditable, and collectively improvable. Commercial use, institutional hosting, and custom innovation are all explicitly welcome—and when modified versions serve users over a network, those users keep the freedom to inspect and obtain the Corresponding Source of the software serving them.

This philosophy statement explains intent only and creates no obligations beyond the terms of GNU AGPL v3.0.

---

## 3. What You Are Permitted to Do

Under the GNU AGPL v3.0, you are free to:

- **Run and use** ACE for any purpose, including academic, personal, institutional, or **commercial** use.
- **Study and inspect** the source code and build scripts.
- **Modify** ACE to adapt workflows, UI components, or integrations to your institution's requirements.
- **Redistribute** verbatim or modified copies under `AGPL-3.0-only`, provided you preserve copyright notices, supply `LICENSE`, and fulfill Applicable Source obligations.

You are **never required** to submit patches or modifications upstream to the original ACE maintainers.

---

## 4. Private Use vs. Distribution vs. Network Use (Section 13)

AGPL obligations depend on how you use and share the software:

1. **Private Use & Private Modifications:** Running modified ACE strictly internally/privately (for your own testing or without distributing copies and without letting external/other users interact remotely over a network, outside Section 13 coverage) does not require publishing your private modifications.
2. **Conveying / Distributing Copies (Sections 4–6):** If you distribute source or built/containerized binaries of ACE, you must license the whole covered work under `AGPL-3.0-only`, keep notices intact, include a copy of `LICENSE` and `THIRD_PARTY_NOTICES.md`, and provide or offer the Corresponding Source.
3. **Remote Network Interaction (Section 13 — Crucial for Hosted Deployments):** If you modify ACE and **run your modified version on a server so users interact with it remotely over a network** (such as a hosted school or college portal):
   - Your deployment interface must prominently offer all users interacting remotely an opportunity to receive the **Corresponding Source** of your modified version from a network server at no charge.
   - Simply linking to an upstream repository you did not modify when running your **modified** version does **not** satisfy Section 13 if that upstream link lacks your modifications.
   - Configure `NEXT_PUBLIC_SOURCE_CODE_URL` in your build/deployment environment so ACE displays the exact tag, commit, or downloadable archive URL for the version actually deployed.

---

## 5. Third-Party Components & Font Licensing

ACE builds on third-party packages and fonts whose copyrights remain with their respective owners. GNU AGPL does not relicense standalone upstream works:

- Code dependencies (`Next.js`, `React`, `Drizzle ORM`, `Postgres.js`, `Zod`, `Lucide React`, etc.) retain their permissive or compatible licenses (`MIT`, `Apache-2.0`, `ISC`, `Unlicense`, `CC-BY-4.0`, optional `sharp-libvips` `LGPL-3.0-or-later`).
- Typography (`Zalando Sans Expanded`) is licensed under the **SIL Open Font License 1.1 (`OFL-1.1`)** with Reserved Font Name `"Zalando"`, allowing bundling alongside AGPL software (`OFL-1.1` Section 5) while keeping `OFL-1.1` attribution intact.
- Consult [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) and [`licenses/third-party/`](../../licenses/third-party/) when redistributing source archives or containerized builds.

---

## 6. Deployment Administrator Responsibilities

Before hosting ACE publicly or inside an institution:

1. **Configure Corresponding Source:** Set `NEXT_PUBLIC_SOURCE_CODE_URL` to a verified `https://` URL pointing to your deployed version's exact Corresponding Source (or release tarball). Do not embed credentials or tokens in the URL.
2. **Preserve Build Reproducibility:** Include all source code, package manifests (`package.json`, `apps/web/package-lock.json`), configuration scripts, and `THIRD_PARTY_NOTICES.md` / `licenses/third-party/` needed to rebuild the deployed artifact—without private secrets or student databases.
3. **Separate Software Freedom from Institutional Privacy:** GNU AGPL covers ACE's **source code and build definitions only**. Never expose `.env*`, `AUTH_SESSION_SECRET`, `.attendance-dev.json`, student personal data, student IDs/registration numbers, or database backups under a source-sharing offer ([PRIVACY.md](../../PRIVACY.md)).

---

## 7. Branding & Trademarks

- The names **ACE** and **Adaptive Campus Ecosystem** and the **Keystone Apex Triad** mark identify the project visually. Neither is currently claimed as a registered trademark, and no separate proprietary brand license applies. Note that the `Zalando` portion of the bundled `Zalando Sans Expanded` typeface remains a Reserved Font Name under `OFL-1.1`.

---

## 8. Warranty & Liability Disclaimer

As stated in Sections 15 and 16 of [`LICENSE`](../../LICENSE), ACE is distributed **without any warranty** (neither express nor implied, including warranties of merchantability or fitness for a particular purpose). Neither copyright holders nor contributors are liable for damages arising from the use or inability to use the program.
