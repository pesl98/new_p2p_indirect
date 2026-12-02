# ProcureFlow daily sprint log

Owner: Peter (`pesl98`). Program routed by Software Architect.

This file is the register for the daily sprint program. **Every future feature PR appends a row** to the sprint table below (number, title, merge SHA when known, date) and sets that sprint’s status.

The narrative of what has shipped is [PROGRAM-REPORT.md](PROGRAM-REPORT.md). This file stays the register.

## How we run dailies

Each day is one sprint with a single goal and, preferably, one pull request.

| Field | What to record |
| --- | --- |
| Date | The day the sprint opened (UTC). |
| Goal | One sentence. Stay inside that goal. |
| PR | Link to the pull request. Fill the number after the PR is opened. Leave the merge SHA blank until it merges. |
| Status | `done` when the PR is open and the sprint’s done-when list is met, waiting on Architect + Peter review. `blocked` when a dependency or decision stops the work. Do not merge from the sprint PR until that review. |

A sprint is not done because the code compiles. It is done when its own checklist is met and the row in this file points at the PR.

## Design principles (from Storycodes)

Different domain. Reuse the concepts on ProcureFlow. Do not port Storycodes or out-of-home features.

Use these from here on:

1. **Fail-closed controls live in the database and the server**, not only in the UI. Sprint 1 is already on this path: a hidden sidebar item is not an authorization boundary.
2. **Append-only decision and evidence** where money or compliance matters. Prefer verification-style reports that re-derive totals from immutable records. That feeds Sprint 3 (audit / compliance reporting).
3. **Role lenses without spoofable body ids.** The signed-in session is the actor (Sprint 1).
4. **Later integrations use scoped API keys and rate limits** (Partner-API style), not a shared persona. That is Sprint 4, not this PR.
5. **One database per customer** stays the isolation model. No shared-row `org_id`.

**Don’t port:** Storycodes Petri-everywhere, the always-302 resolver, or scan metrics.

## Product backlog

Peter’s order. Do not start a later item inside an earlier sprint’s PR.

1. **Full authorization rewrite** — Sprint 1 (this program’s first PR). End demo-open / body-persona auth. Session on all mutating and sensitive reads. No SSO in this sprint.
2. **SSO / SAML / OIDC** — Sprint 2. An OIDC or SAML callback mints the same `pf_session` cookie. `identityProvider` is `local`, `oidc`, or `saml`.
3. **Audit / compliance reporting**
4. **Integrations**
5. **Currency selection** — Sprint 5. One deployment currency, default EUR, shared formatter, locale `nl-NL`. No in-app picker and no foreign exchange.
6. **Translation / i18n** — Dutch (Netherlands) UI so the product is useful for NL users. Sprint 6. It was not part of Sprint 5.

Item 6 is Sprint 6 (below).

## Recent history on `main` (before this program)

These merged feature PRs are context, not part of the daily program. The log below focuses on the new sprints.

| PR | Theme | Merge SHA | Date |
| --- | --- | --- | --- |
| [#41](https://github.com/pesl98/new_p2p_indirect/pull/41) | Deploy and operations manual | `d3e8b656` | on `main` |
| [#42](https://github.com/pesl98/new_p2p_indirect/pull/42) | Service procurement (lump sum, hours, days) | `736f328` | on `main` |
| [#43](https://github.com/pesl98/new_p2p_indirect/pull/43) | Consignment stock, separate from owned GRN | `dfd83b7` | on `main` |
| [#44](https://github.com/pesl98/new_p2p_indirect/pull/44) | View PO document trail | `5560f8b` | on `main` |
| [#45](https://github.com/pesl98/new_p2p_indirect/pull/45) | Metered utilities and vendor-managed bulk | `71d0ee8` | on `main` |

## Sprint register

| Sprint | Date | Goal | PR | Title | Merge SHA | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 2026-10-02 | Full authorization rewrite: session identity on the P2P API; no body persona spoofing; no SSO | [#46](https://github.com/pesl98/new_p2p_indirect/pull/46) | Sprint 1 — Full authorization rewrite | `e6bdf1ea7ba144c12a95da4cabeebd9430def42a` | merged |
| 2 | 2026-10-05 | SSO / SAML / OIDC: a validated IdP callback mints the same `pf_session` cookie | [#47](https://github.com/pesl98/new_p2p_indirect/pull/47) | Sprint 2 — SSO / SAML / OIDC | `9bbd4fbf83ce5277a18435d2693d91aa58b755da` | merged |
| 3 | 2026-10-06 | Audit and compliance reporting: append-only evidence and verification-style reports | [#48](https://github.com/pesl98/new_p2p_indirect/pull/48) | Sprint 3 — Audit and compliance reporting | `4472b2725a70f7743a978ecfb5cdd02488aca72e` | merged |
| 4 | 2026-10-06 | Integrations: scoped API keys, master-data upserts, signed webhooks, and ERP export | [#49](https://github.com/pesl98/new_p2p_indirect/pull/49) | Sprint 4 — Integrations | `d050d330ef7c8c58080d2f102053a6838a69e7ab` | merged |
| 5 | 2026-10-06 | EUR as the deployment currency: one shared formatter, `CURRENCY` env, currency code on outbound money | [#50](https://github.com/pesl98/new_p2p_indirect/pull/50) | Sprint 5 — EUR currency | `8a025b4ff35e6eee3346cadec8ee13b12b288850` | merged |
| 6 | 2026-10-07 | Dutch (Netherlands) UI: message catalog, default locale `nl-NL`, comma decimal amount entry | [#52](https://github.com/pesl98/new_p2p_indirect/pull/52) | Sprint 6 — Dutch (NL) i18n | `a41ec42a327afe2c0d28211c7e9a17d3343450a5` | merged |
| 7a | 2026-10-08 | Inbound supplier invoices API: `invoices:write` posts a supplier invoice through the same match, duplicate, and exception pipeline | [#53](https://github.com/pesl98/new_p2p_indirect/pull/53) | Sprint 7a — Inbound supplier invoices API | `91f7e541e8a9e9a6e7972dd3ab6fee7c26dc3ddf` | merged |
| 7b | 2026-10-08 | PDF invoice upload, OCR proposals, and a finance inbox that posts through the Sprint 7a service | [#54](https://github.com/pesl98/new_p2p_indirect/pull/54) | Sprint 7b — PDF invoice upload, OCR proposals, finance inbox | `cdefb448106f0c5a52d583e9abe69f02facc8802` | merged |
| 8.0 | 2026-10-08 | Turso transaction isolation, Preview/Prod database split (code), and the leftover `invoice_proposals.pdf_bytes` check | [#55](https://github.com/pesl98/new_p2p_indirect/pull/55) | Sprint 8.0 — Transaction isolation and preview database | `ca4eb1372ffee56215726b30d4a53a2acb020603` | merged |
| 8a | 2026-10-08 | Buyer RFQ drafts: schema, lines, PDFs, invitees, weights, evaluators | [#56](https://github.com/pesl98/new_p2p_indirect/pull/56) | Sprint 8a — Data model and buyer RFQ authoring | `b2d2b01e18109946d489d4a5080a999775671da4` | merged |
| 8b | 2026-10-09 | Supplier portal: magic links, sealed bids, copy-link delivery | [#57](https://github.com/pesl98/new_p2p_indirect/pull/57) | Sprint 8b — Supplier portal and sealed bids | `f55f7177cf5514236f3be6454711296193a8d036` | merged |
| 8c | 2026-10-10 | Comparison, scoring, award requisition, SoD, and POs | [#59](https://github.com/pesl98/new_p2p_indirect/pull/59) | Sprint 8c — Comparison, scoring, award, and POs | `2d50c015f3f581843c78e98b292e05515e3dd428` | merged |
| 8d | 2026-10-11 | Hardening: email, integrations, tick, demo seed, docs | [#71](https://github.com/pesl98/new_p2p_indirect/pull/71) | Sprint 8d — Hardening, email, integrations, demo seed, and docs | `fcf7b9bab801a735823092c631123497921cf388` | merged |
| — | 2026-11-20 | Refuse to boot when `SESSION_SECRET` is missing, the development default, or shorter than 32 characters | [#84](https://github.com/pesl98/new_p2p_indirect/pull/84) | Security: refuse an insecure SESSION_SECRET | `d417837d2ae31a736ef9125135889d15377140d5` | merged |
| — | 2026-11-20 | Refuse the demo password and the persona switcher outside local development | [#85](https://github.com/pesl98/new_p2p_indirect/pull/85) | Security: refuse the demo password outside local | `ce8ac561edac6ff84d41a4ce95cba0d92cdb3e1a` | merged |
| — | 2026-11-20 | Refuse the destructive demo seed against a remote database | [#86](https://github.com/pesl98/new_p2p_indirect/pull/86) | Security: refuse the demo seed against a remote database | `0cc06d3e05c1c32b30bebd31ef7e49b8e29af478` | merged |
| — | 2026-11-21 | Close the unauthenticated first-admin HTTP bootstrap | [#87](https://github.com/pesl98/new_p2p_indirect/pull/87) | Security: fail-closed first-admin bootstrap | `213855c9208271400b2778ebb818265156803a34` | merged |
| — | 2026-11-22 | Revoke sessions on credential and role changes; stop confirming passwords of inactive users | [#95](https://github.com/pesl98/new_p2p_indirect/pull/95) | Security: session revocation and inactive login | `ab68bbca15e50b9c2abce3c5b5ff83f26250ce86` | merged |
| — | 2026-11-23 | Refuse a half-set Turso URL/token pair, and reject a SESSION_SECRET shorter than 32 characters in the customer CLIs | [#97](https://github.com/pesl98/new_p2p_indirect/pull/97) | Security: fail-closed Turso env pair + SESSION_SECRET length | `baf21e0d8ff7ffb1d9b983034f49a95ba1678bb5` (merged 2026-11-23 08:40 Europe/Amsterdam) | merged |
| — | 2026-11-24 | Persist the login rate limit in the customer database so it holds across Vercel instances and cold starts | [#98](https://github.com/pesl98/new_p2p_indirect/pull/98) | Security: database-backed login rate limit | `c93bcecfacf717ab6cd6a6ed867905ca8369b01f` | merged |
| — | 2026-11-24 | Cap active login-rate rows at 50,000 so a burst of distinct addresses cannot grow the table inside one window | [#99](https://github.com/pesl98/new_p2p_indirect/pull/99) | Cap active login rate windows at 50,000 rows | `2d4cac07d642705a91733b95898542142b8aab4e` | merged |
| — | 2026-11-25 | Stop a shell that still holds another customer's Turso URL or generated secret from writing it into a different customer, and stop `vercel env add` from overwriting a key unless `--rotate` is passed | [#103](https://github.com/pesl98/new_p2p_indirect/pull/103) | Deploy safety: cross-customer shell guard | `f61a11afcd0fb438c9de6a0a380c528c0a1aa3c6` | merged |
| — | 2026-11-26 | Dump the customer database outside the git checkout before offboard destroys it, and remove the full per-environment secret list | [#105](https://github.com/pesl98/new_p2p_indirect/pull/105) | Deploy 1 offboard safety: dump before destroy | `e9ec33c59b8e95ef2e4ecc43c707767253e36112` | merged |
| — | 2026-11-27 | One Turso group `procureflow-<slug>` plus a production database and a preview database in that group; stop when a new group would exceed quota | [#107](https://github.com/pesl98/new_p2p_indirect/pull/107) | Deploy 1: one Turso group per customer + preview database | `b476effbca3ee6ddeb1b7222d6732f42cd8900de` | merged |
| — | 2026-11-29 | Dependabot: lucide-react 1.80.0 in the client | [#108](https://github.com/pesl98/new_p2p_indirect/pull/108) | Bump lucide-react from 1.75.0 to 1.80.0 in /client | `bf3ce9f50a828e080381522d8a02035668dd6fd8` | merged |
| — | 2026-11-29 | Dependabot: @node-saml/node-saml 5.2.0 | [#112](https://github.com/pesl98/new_p2p_indirect/pull/112) | Bump @node-saml/node-saml from 5.1.0 to 5.2.0 | `641f71426b2d2f9cf1ea1ef368353f0000e3f429` | merged |
| — | 2026-11-29 | Dependabot: ai 7.0.181 | [#110](https://github.com/pesl98/new_p2p_indirect/pull/110) | Bump ai from 7.0.140 to 7.0.181 | `0d8ebaabdc253c672cd542566f4cfdc1217dabd7` | merged |
| — | 2026-11-29 | Per-environment secrets in `vercel:customer`: separate Production and Preview values, sensitive flag, `PROCUREFLOW_TENANT` on both | [#113](https://github.com/pesl98/new_p2p_indirect/pull/113) | Deploy 1 §3.1: per-environment Vercel secrets | `89cee42b7cf63d7ae93665723bfb9affcbf092ad` | merged |
| — | 2026-12-01 | Docs-only record of #113 as merged | [#114](https://github.com/pesl98/new_p2p_indirect/pull/114) | Record the per-environment secrets sprint as merged | `2eb185e22508594cc707d7b05ac1ea8fd49db000` | merged |
| — | 2026-12-01 | Dependabot: @vercel/functions 3.11.4 | [#111](https://github.com/pesl98/new_p2p_indirect/pull/111) | Bump @vercel/functions from 3.10.6 to 3.11.4 | `b7b00b3630ee790d1fc92ff7e8a7cce1af00ea40` | merged |
| — | 2026-12-01 | Deploy 1: mint `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` per environment in `vercel:customer` | [#115](https://github.com/pesl98/new_p2p_indirect/pull/115) | Mint portal, cron, and webhook secrets in vercel:customer | `5344c76ec27af8ad2d2185ead3f663dd5cad4ca1` | merged |
| — | 2026-12-02 | Re-running onboard against an installed customer is a reported no-op | [#117](https://github.com/pesl98/new_p2p_indirect/pull/117) | Deploy 1: installed-detection no-op re-run | | done |

## Sprint 1 — Full authorization rewrite

**Date:** 2026-10-02

**Goal:** End demo-open / body-persona auth. The signed-in user is the actor on mutating routes and on sensitive reads (approvals inbox, buyer inbox, AP). Fail closed. Design the session so OIDC/SAML can mint the same cookie later. Do not build SSO here.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/46 (#46).

**Merge SHA:** `e6bdf1ea7ba144c12a95da4cabeebd9430def42a` (squash-merged).

**Status:** merged.

### Done when

- Unauthenticated calls that used to work with a persona id are rejected (401).
- The logged-in user’s identity drives approvals, the buyer inbox, and AP actions. A mismatched body id is 403.
- Seed/demo login is documented (below).
- Tests cover authorization on the critical routes.
- This file has the Sprint 1 row and the PR link.

### Seed / demo login

`npm run seed` is destructive. It reloads eight demo personas and sets the same password on each account.

| | |
| --- | --- |
| Password | `ProcureFlow!demo` |
| Example | `elena.rostova@company.com` / `ProcureFlow!demo` |
| Also | `alice.chen@company.com`, `bob.martinez@company.com`, `carol.zhang@company.com`, `david.miller@company.com`, `priya.nair@company.com`, `james.okonkwo@company.com`, `sofia.berg@company.com` |

Empty customer databases do not use that password. Bootstrap the first admin with `npm run bootstrap-admin` and sign in with the password you chose. (`POST /api/auth/bootstrap` was open in this sprint; as of 2026-11-21 it is fail-closed unless `BOOTSTRAP_TOKEN` is set. See the security entry at the end of this file.)

`DEMO_PERSONA_SWITCHER=1` shows a header dropdown that signs in again with `ProcureFlow!demo`. It is off by default. It is not a way to skip the session.

### What the session covers

Public without a cookie: `GET /api/health`, `GET /api/auth/config`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/bootstrap`, `GET /api/auth/me` (401 when signed out). `POST /api/auth/bootstrap` remains on this list (no session) but, as of 2026-11-21, creates nothing unless `BOOTSTRAP_TOKEN` is configured and sent as `X-Bootstrap-Token`.

Everything else under `/api` requires `pf_session`. Actor fields (`approver_id`, `requester_id`, `received_by`, `created_by`, `actor_name`, and the same kind of field on goods, services, consignment, utilities, bulk, contracts, and delegations) come from `req.user`.

Later SSO should resolve the IdP subject to a local `users.id` and call `signSessionToken`. `GET /api/auth/config` reports `identityProvider: "local"` until that sprint.

That callback is Sprint 2 (below). Sprint 1’s cookie format is unchanged.

## Sprint 2 — SSO / SAML / OIDC

**Date:** 2026-10-05

**Goal:** An OIDC or SAML login callback mints the same `pf_session` cookie Sprint 1 uses. Missing or invalid SSO configuration fails closed. Local password login keeps working where it is configured.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/47 (#47).

**Merge SHA:** `9bbd4fbf83ce5277a18435d2693d91aa58b755da` (squash-merged).

**Status:** merged.

### Done when

- `identityProvider` can be `local`, `oidc`, or `saml`.
- A mapped user’s OIDC or SAML callback sets `pf_session`. Unknown users are rejected unless an admin explicitly enables provisioning.
- Bad state, nonce, signature, audience, expiry, recipient, and replay are rejected. Missing SSO config mints no session.
- Sprint 1 still fails closed: business APIs without the cookie are 401.
- Deploy and onboarding docs say how to configure OIDC and SAML for one customer.
- This row points at the PR.

### Decisions

- **One customer, one deployment, one database.** IdP endpoints and secrets are environment variables on that deployment. `tenant_settings` (singleton `id = 1`) stores only `sso_provisioning` (default off) and `sso_default_role` (default `requester`). Secrets are not written to the database.
- **User mapping.** Look up `user_identities` (`provider`, `subject`) first. If that row exists, the linked user signs in (inactive users are rejected). Otherwise match `users.email` case-insensitively. OIDC requires `email_verified` true for that match. A signed SAML email is treated as verified. The first verified email match stores the subject. A subject already linked to a different user is rejected (`sso_identity_conflict`).
- **Unknown users are rejected** (`403 sso_user_unknown`) unless provisioning is explicitly on: `SSO_PROVISIONING=1` or an admin sets `tenant_settings.sso_provisioning`. Just-in-time users get the configured default role, never a role from an IdP claim, the callback query, or a `role` field on the settings body. The role is `SSO_DEFAULT_ROLE` when that value is one of the five roles, otherwise the tenant row, otherwise `requester`. Approval limit is 0. No password is stored. An invalid provisioning flag or default role does not disable SSO for mapped users; a provision attempt then fails closed (`sso_provisioning_misconfigured`).
- **Same cookie.** Success calls `signSessionToken` and sets `pf_session`. There is no second identity header. Browser clients redirect to `APP_BASE_URL` `/`. RelayState is not used as a redirect.
- **Local passwords stay.** `LOCAL_LOGIN` defaults on. `LOCAL_LOGIN=0` disables `POST /api/auth/login` (`403 local_login_disabled`) and does not open an unauthenticated path. Demo seed remains any seeded email plus `ProcureFlow!demo`. The first admin on an empty database is `npm run bootstrap-admin` (the JIT default role is `requester`, so SSO does not create that admin). `POST /api/auth/bootstrap` is optional and fail-closed as of 2026-11-21.
- **Validation libraries.** OIDC uses `openid-client` (authorization code, PKCE S256, state, nonce, and `enableNonRepudiationChecks` so the ID token signature is checked against the issuer JWKS, plus issuer, audience, and expiry). SAML uses `@node-saml/node-saml` (signature, audience, `NotOnOrAfter`, `InResponseTo`). This app also requires the assertion `Recipient` to equal the ACS URL and records the assertion id. SP-initiated only. At least one of assertion signature or response signature must be required. `SAML_WANT_ASSERTIONS_SIGNED` defaults true; `SAML_WANT_RESPONSE_SIGNED` defaults false.
- **Evidence, not Sprint 3.** `sso_login_events` and `sso_assertion_uses` are append-only inserts. There is no audit report API. `sso_requests` are single-use and deleted when the attempt finishes.
- **Fail closed.** `IDENTITY_PROVIDER` unset or `local` is password login. `oidc` or `saml` with a missing or invalid IdP setting leaves `ssoReady` false: start and callback return `503 sso_not_configured` and set no cookie. An unknown provider value does the same and does not fall through to a persona.

### Configure one customer

Set these on that customer’s deployment only. Full tables: [DEPLOYMENT.md](DEPLOYMENT.md) and [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md).

OIDC: `IDENTITY_PROVIDER=oidc`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `APP_BASE_URL`. Optional `OIDC_REDIRECT_URI` (default `{APP_BASE_URL}/api/auth/oidc/callback`) and `OIDC_SCOPES` (default `openid email profile`; must include `openid`). Register the redirect URI on the IdP.

SAML: `IDENTITY_PROVIDER=saml`, `SAML_ENTRY_POINT`, `SAML_IDP_CERT`, `SAML_IDP_ISSUER`, `SAML_SP_ENTITY_ID`, `APP_BASE_URL`. Optional `SAML_ACS_URL` (default `{APP_BASE_URL}/api/auth/saml/acs`) and `SAML_AUDIENCE` (default entity id). Give the IdP `GET /api/auth/saml/metadata`.

Provisioning (optional, default off): `SSO_PROVISIONING=1` and/or an admin `PUT /api/auth/sso-settings` with `{ "provisioning": true, "defaultRole": "requester" }`. `sso_provisioning` and `sso_default_role` are aliases. A bad role, a bad flag, or disagreeing aliases is rejected and does not change the row. `SSO_DEFAULT_ROLE` overrides the stored role when it is a valid role.

## Sprint 3 — Audit and compliance reporting

**Date:** 2026-10-06

**Goal:** An auditable trail for auth, SSO, and the procurement decisions that move money, plus compliance reports an admin or finance user can query and export. Fail closed for everyone else.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/48 (#48).

**Merge SHA:** `4472b2725a70f7743a978ecfb5cdd02488aca72e` (squash-merged).

**Status:** merged.

### Done when

- `audit_logs`, `sso_login_events`, and `sso_assertion_uses` reject UPDATE and DELETE in the database. Local auth, user/role changes, SSO settings, JIT user create, and CSV exports are appended to `compliance_audit_events` with a SHA-256 hash chain the database links.
- Reports cover the audit trail (date, actor, entity, action), approval-policy / segregation of duties, paid documents missing approval or receipt, and a verification report that re-derives totals from line records.
- Admin and finance can read and export. Requester, approver, and procurement are 403. No cookie is 401. Exports are logged. Actor fields come from the session.
- Docs name the migration (`npm run db:migrate` / process start applies the new table and triggers). Tests cover append-only, the session actor, access, each report, and CSV.
- Sprint 1 and Sprint 2 behavior stays: business APIs without `pf_session` are 401, and SSO evidence is read in place rather than copied.

### Decisions

- **Reuse the sound tables.** P2P decisions stay in `audit_logs`. SSO attempts stay in `sso_login_events`. Assertion ids stay in `sso_assertion_uses`. The audit-trail report unions them with `compliance_audit_events`. It does not duplicate SSO rows.
- **Append-only is a trigger.** `BEFORE UPDATE` and `BEFORE DELETE` call `RAISE(ABORT, …)` on those four tables. `sso_requests` stays deletable; it is single-use login state, not evidence.
- **Hash chain only on the new ledger.** Each `compliance_audit_events` row stores `prev_hash` (`GENESIS` on the first row, otherwise the previous `row_hash`) and a SHA-256 hex digest of that link plus a canonical JSON payload. A trigger rejects a broken link or a digest that is not 64 hex characters. The verification report recomputes the digest. `audit_logs` is not hash-chained: many call sites already insert it, historical rows have no digest, and SQLite/Turso HTTP have no shared SHA-256 function to enforce the digest inside the trigger. Tamper of those rows is still blocked by the UPDATE/DELETE triggers.
- **Actor.** New compliance rows take `actor_user_id` and `actor_name` from `req.user` only. A failed local login has no session, so the actor name is the presented email and the user id is the matching account when one exists; a body `actor_name` is ignored. Bootstrap attributes the first admin to the user just created, because no session existed yet. JIT SSO provisioning attributes `USER_CREATED` to that new user; the login itself remains an `sso_login_events` row.
- **Who can read.** `admin` and `finance`. Finance is the existing control lens for payables and segregation. There is no sixth `auditor` role. Procurement, approvers, and requesters fail closed. Reports are read-only; CSV export is the only write, and it appends `COMPLIANCE_EXPORT`.
- **Reports.** See the PR body and [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md). Segregation findings are detective. They do not add a new block on every P2P route.
- **Existing databases.** `npm run db:migrate`, or the next process start, runs `schema.sql`. `CREATE TABLE IF NOT EXISTS` and `CREATE TRIGGER IF NOT EXISTS` add the ledger and the guards. No manual SQL. Demo `npm run seed` still wipes and reloads; it inserts audit timestamps directly because `audit_logs` can no longer be updated.

## Sprint 4 — Integrations

**Date:** 2026-10-06

**Goal:** Customer-facing integrations that plug one ProcureFlow deployment into an external ERP/AP and catalog system: scoped API keys, idempotent vendor and catalog upserts, signed webhooks with a durable outbox, and a pull export. No SSO changes. No EUR (Sprint 5) and no Dutch i18n (Sprint 6).

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/49 (#49).

**Merge SHA:** `d050d330ef7c8c58080d2f102053a6838a69e7ab` (squash-merged).

**Status:** merged.

### Done when

- Admins create, list, and revoke scoped API keys with `pf_session`. The plaintext is shown once. The database stores SHA-256 only. Each key has scopes, an optional expiry, last-used, and a per-key rate limit.
- A missing, invalid, revoked, expired, or out-of-scope key is 401/403. The key is the actor (a named integration principal). It never impersonates a user and a body user id is rejected. Vendor, catalog, and export routes do not accept `pf_session` instead of a key. A key does not open business APIs.
- Vendor and catalog upserts are keyed by external id, idempotent, validated, and written to `audit_logs` and `compliance_audit_events` under that principal. Key create and revoke are on the compliance ledger under the admin session.
- Webhooks for PO issued, goods receipt posted, invoice approved, and payment run created or paid are HMAC-SHA256 signed with a timestamp, queued in `webhook_outbox`, retried with backoff, dead-lettered, and replayable by an admin.
- Approved invoices and payment runs can be pulled as JSON or CSV with `export:read`.
- Webhook URL and signing secret are environment variables on that customer’s deployment. The secret is never stored or returned.
- Docs name the migration and the operator steps. Tests cover the list above. Sprint 1–3 behavior stays: business APIs without a cookie are 401, and the audit tables stay append-only.

### Decisions

- **Partner-API style, not a shared persona.** Principle 4. Scopes shipped: `vendors:write`, `catalog:write`, `export:read`. There is no `invoices:write`. Inbound supplier invoices are a follow-up (see the PR). They are not stubbed.
- **Key storage.** `pfk_` plus 32 random bytes. `api_keys.key_hash` is SHA-256 hex. `key_prefix` is the first 12 characters, for the admin list. Revoke sets `revoked_at`. Rows are not deleted.
- **Rate limit.** Fixed one-minute window in `api_key_rate_windows`, default 60 requests, admin-set from 1 to 6000. Over the limit is 429. The window is per key, in that customer’s database, so it holds across serverless instances.
- **Machine routes ignore the cookie.** `POST /api/integrations/vendors`, `POST /api/integrations/catalog`, and `GET /api/integrations/exports/*` require `Authorization: Bearer pfk_…`. Admin routes (`/api/integrations/keys`, `/api/integrations/outbox`, `/api/integrations/config`) require `pf_session` and role `admin`. That split is intentional.
- **Actor.** Integration writes use `actor_name` = the key’s name, `actor_role` = `integration`, `actor_user_id` = null. A body `user_id`, `actor_name`, `created_by`, or similar is 400. Admin key create/revoke and webhook replay use the session admin, the same way Sprint 3 user changes do.
- **Idempotency.** The external id is the entity key (repeat upsert updates one row). `Idempotency-Key` replays the first successful response for that key and body. The same key with a different body is 409.
- **Upsert shape.** Money is integer cents (`unit_price`). Catalog preferred vendor is `preferred_supplier_external_id`, after the vendor upsert. Supplier `code` is immutable after create. Omitted optional vendor/catalog fields are cleared to their defaults on update, so the same JSON is the same row. Send the full record.
- **Webhooks.** Events: `po.issued`, `receipt.posted` (goods receipt, not a service entry), `invoice.approved`, `payment_run.created`, `payment_run.paid`. Header `X-ProcureFlow-Signature: t=<unix>,v1=<hex>` is HMAC-SHA256 of `${t}.${rawBody}` using `WEBHOOK_SIGNING_SECRET`. Receivers should reject a timestamp more than 5 minutes off and dedupe on `evt_<outbox id>`. The timestamp is the send time, so a retry is a new signature for the same event id.
- **Outbox.** Inserted in the same transaction as the business write. Status `pending`, then `delivered` or `dead`. Five attempts. Backoff after a failure is 30s, 2m, 10m, 1h. A missing URL or secret does not burn attempts. Replay (admin) resets the attempt count and tries again. `npm start` retries every 30 seconds. On Vercel the write attempts once, and later retries run from **Deliver pending**, replay, or the next business event’s sweep. There is no platform cron.
- **Config.** `WEBHOOK_TARGET_URL` and `WEBHOOK_SIGNING_SECRET` are environment variables on that one deployment (Production and Preview). `vercel:customer` does not set them. They are not in the database. `GET /api/integrations/config` returns booleans and the target host only.
- **Export.** `GET /api/integrations/exports/invoices` defaults to `approved_for_payment` (`paid` optional). `GET /api/integrations/exports/payment-runs` defaults to `executed` (`draft` or `all`). `?format=csv` or `Accept: text/csv`. Amounts are cents. At Sprint 4, JSON `currency` was hardcoded `USD`. Sprint 5 replaces that value with the deployment currency (default `EUR`) and adds `currency` on money-bearing webhook payloads. Each pull appends `INTEGRATION_EXPORT` on the compliance ledger.
- **Existing databases.** `npm run db:migrate`, or the next process start, creates the five new tables (`CREATE TABLE IF NOT EXISTS`). No hand-written SQL. SSO is unchanged.

## Sprint 5 — EUR currency

**Date:** 2026-10-06

**Goal:** Make EUR the deployment currency so a Netherlands customer is not shown hardcoded USD or `$`. One shared formatter. One `CURRENCY` setting. No Dutch UI translation (Sprint 6) and no foreign exchange.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/50 (#50).

**Merge SHA:** `8a025b4ff35e6eee3346cadec8ee13b12b288850` (squash-merged).

**Status:** merged.

### Done when

- Money on screen, in server-generated text, in seed copy, and in the manuals formats through one shared formatter. The default currency is EUR. Locale is `nl-NL`.
- `CURRENCY` is optional, allowlisted (`EUR`, `USD`), and refuses to boot on any other value. Unset means EUR.
- Stored amounts stay integer cents. No migration and no rescale. EUR and USD both use two decimal places.
- Integration export JSON, payment-run CSV, money-bearing webhook payloads, and the compliance verification report carry an explicit `currency` code. Existing cent fields stay. `receipt.posted` is unchanged (no amount).
- SSO, `pf_session` fail-closed auth, the append-only compliance ledger, and the webhook dispatcher/drain are unchanged.
- Tests cover the formatter, a client `$` guard, export and webhook currency, and config validation. `npm test` is green.
- This row points at the PR.

### Decisions

- **Storage.** Columns are already integer cents (`unit_price`, `total_amount`, budgets, invoice totals, `price_variance`, `approval_limit`, `annual_value_cents`, payment-run snapshots). The API still returns cents. Because EUR and USD both have two decimal minor units, switching `CURRENCY` does not convert or rescale stored values. No migration.
- **Formatter.** `shared/currency.js` is the only display path (`formatMoney` on the client and the server). Locale is `nl-NL` for every allowlisted currency, so a Netherlands customer sees `€ 1.295,00` (the space after the symbol is U+00A0). USD in that locale is `US$ 1.295,00`. Rounding is half away from zero, then the grouped major and two-digit minor are written from integers so large amounts do not depend on binary floats. Null and non-finite amounts format as zero. `formatCents` stays a symbol-free dot-decimal (`749.00`) for non-display use.
- **Config.** `CURRENCY` unset or blank is EUR. `eur` / `usd` are accepted and uppercased. Anything else throws `CurrencyConfigError` (`currency_misconfigured`, HTTP 503) at boot and does not silently fall back. The client reads `currency` from `GET /api/auth/config` and fails closed to EUR if that value is missing or not on the allowlist. `GET /api/health` also returns `currency`. There is no picker and no FX. Numeric inputs stay dot-decimal major units; Dutch comma entry is Sprint 6.
- **Outbound data.** Invoice and payment-run export JSON `currency` is the deployment code (it was hardcoded `USD`). The invoice CSV already had a `currency` column; the value follows `CURRENCY` and the column position is unchanged. The payment-run CSV gains `currency` as the last column. Webhook payloads that already include cent amounts (`po.issued`, `invoice.approved`, `payment_run.created`, `payment_run.paid`) gain `currency`. `receipt.posted` has no money fields and no `currency` field. The compliance verification JSON gains top-level `currency`; its CSV gains a trailing `currency` column. The audit-trail CSV header is unchanged. Cent field names and values are unchanged.
- **Left alone.** SSO, session auth, append-only ledger triggers, integration route behavior, and the webhook outbox dispatcher/drain. No email sender exists to update.

## Sprint 6 — Dutch (NL) i18n

**Date:** 2026-10-07

**Goal:** Make the user-facing UI Dutch (Netherlands) so an NL customer can work in the product, with a catalog the team can extend, and accept comma decimals on amount fields.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/52 (#52).

**Merge SHA:** `a41ec42a327afe2c0d28211c7e9a17d3343450a5` (squash-merged).

**Status:** merged.

### Done when

- Login, navigation, dashboards, requisitions, approvals, purchase orders, receipts, invoices, payments, and the existing admin and settings screens are Dutch.
- English is not the primary copy on those surfaces. Seed and demo names and emails stay. API machine codes stay English and the UI maps them to Dutch.
- Strings live in a message catalog with `t()` and `useI18n()`. Default locale is `nl-NL`. There is no language picker.
- Amount fields accept `1.295,50`. Stored values stay integer cents. `formatMoney` and `shared/currency.js` stay as Sprint 5 left them.
- SSO, `pf_session`, the compliance ledger, integrations, and the Sprint 5 currency tests still pass. `npm test` is green.
- This row points at the PR.

### Decisions

- **Catalog, not a framework.** The app had no i18n library. `client/src/i18n.js` loads `client/src/i18n/nl-NL.js` (merged from `client/src/i18n/parts/`). `t('key', { name })` replaces `{name}`. `useI18n()` subscribes to `setLocale` so a later locale can re-render. Only `nl-NL` is registered. An unknown locale falls back to `nl-NL`. `html lang` is `nl-NL`.
- **What stays English.** Persona names, emails, document numbers, category and status values sent to the API, scope names, and text already stored in the database (audit details, justifications, seed descriptions). Actor-name fallbacks written onto the ledger stay the previous English strings so audit rows do not change shape.
- **Errors.** `presentError` maps known API sentences and machine codes (`sso_not_configured`, `Invalid email or password`, and the same kind of message) to Dutch. Anything else becomes a Dutch fallback. The API response itself is unchanged.
- **Notices.** Success banners and match findings the server still writes in English are translated on display by `presentNotice`. Unmapped text becomes a Dutch fallback. The stored sentence is not rewritten.
- **Amounts.** `parseMajorAmount` / `toCents` on the client: comma is the decimal separator, dot is thousands (`1.295,50` → 129550 cents). A single dot with one or two fractional digits still parses (`749.00`) so a paste does not become zero. `1.295` is one thousand two hundred ninety-five. Empty or invalid text is 0, as before. `formatMajorInput` shows `1.295,50` in the field. Quantity, meter, and capacity inputs are not money and stay as they were. Server `toCents` and `shared/currency.js` are unchanged.
- **Left alone.** SSO, session auth, the append-only ledger, integration routes, `CURRENCY`, webhook drain, and the Sprint 5 icon follow-ups.

## Sprint 7a — Inbound supplier invoices API

**Date:** 2026-10-08

**Goal:** Let an ERP, e-invoicing hub, or scanning service post a supplier invoice with a scoped API key, through the same match, duplicate, and exception pipeline as an invoice entered on screen.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/53 (#53).

**Merge SHA:** `91f7e541e8a9e9a6e7972dd3ab6fee7c26dc3ddf`

**Status:** merged.

Sprint 6 stays merged at `a41ec42a327afe2c0d28211c7e9a17d3343450a5` (#52). Sprint 7b (PDF upload, OCR proposals, finance inbox) is a separate draft on `main` and is not in the 7a commit.

### Done when

- A key can include `invoices:write`. `POST /api/integrations/invoices` requires `Authorization: Bearer pfk_…`, ignores `pf_session`, and uses the Sprint 4 scope check, per-key rate limit, and `Idempotency-Key` replay.
- The invoice is created by `createSupplierInvoice`. The UI route still goes through `createVendorInvoice`, which calls that function. Match tolerance, duplicate soft-hold, and `variance_flagged` on the exception workbench are the existing ones.
- The PO exists and is issued (open statuses `issued`, `acknowledged`, `partially_received`, `received`). The vendor is the PO vendor. Lines are PO lines. Amounts are integer cents. `currency` equals the deployment currency or the call is rejected. A failed call does not leave a partial invoice.
- `external_id` is create-once. The same payload is a no-op. A different payload does not rewrite a matched, variance, approved, paid, or rejected invoice.
- Each API create appends `INTEGRATION_INVOICE_CREATED` on `compliance_audit_events` with the key name, role `integration`, null user id, and the key id in `details`. The same transaction enqueues `invoice.created`. `invoice.approved` is emitted only when AP approves, the same as the UI path.
- Administration → Integrations offers `invoices:write` with a Dutch label. The scope token stays English.
- Docs and this section describe the route, the example, the error codes, and the follow-ups (UBL/Peppol, OCR/PDF as Sprint 7b). `npm test` is green.

### Decisions

- **Same pipeline.** `createSupplierInvoice({ header, lines, actor, source, dryRun })` is the only create. `source` is `ui` or `integration`. `dryRun: true` runs the match and the duplicate check and writes nothing, so Sprint 7b can preview an OCR proposal without a second matcher. A real create runs that match once, inside the write transaction, not once as a preview and again while saving. There is no preview HTTP route in this PR.
- **Create-once external id.** Vendor and catalog upserts update the linked row. An invoice does not. After the first success, the same `external_id` plus the same business payload returns **200** (`created: false`, `unchanged: true`) and does not append another compliance event. Any difference returns **409** `invoice_immutable`. Statuses that must not be rewritten include `matched`, `variance_flagged`, `approved_for_payment`, `paid`, and `rejected`. A second `external_id` that reuses `(supplier_id, invoice_number)` is **409** `duplicate_invoice_number` and rolls back.
- **Issued PO.** Invoicing happens after receipt, so `partially_received` and `received` count as issued and open. `draft`, `closed`, and `cancelled` are `po_not_issued`.
- **Currency and amounts.** `currency` is required and must equal `CURRENCY` (default `EUR`, allowlist unchanged). No conversion. A missing code is `currency_required`. A wrong code is `currency_mismatch`, and the error text names the deployment currency only — it does not echo the caller’s value. Money is a safe integer number of cents (`Number.isSafeInteger`). `unit_price` must be greater than 0. `tax_amount` may be 0 and must not be negative. `1e20` is `invalid_amount`. `po_not_found` is always **404**, including when `po_id` and `po_number` name different orders.
- **Actor.** Sprint 4 convention: key name, role `integration`, null user id, `api_key_id` inside `details`. The matcher row stays `System 3-Way Matcher` and the duplicate row stays `System Duplicate Detector`, so the UI audit shape does not change. A body user or actor id is **400** `actor_rejected`.
- **Webhooks.** Create enqueues `invoice.created` in the same transaction as the invoice, for a UI post and an API post. `invoice.approved` is still written only in the approve transaction. `postInboundInvoice` opens that transaction itself; the route’s idempotency wrapper is not what makes the invoice and the external-id link atomic.
- **UI copy.** The scope checkbox shows the English token and a Dutch label (`Inkomende facturen schrijven`). Other scopes on that form got Dutch labels too. The API value is unchanged.
- **Existing databases.** Invoice external ids go in `integration_invoice_links` (`CREATE TABLE IF NOT EXISTS`). `integration_entity_links` stays supplier and catalog only. There is no table rebuild and no `DROP`. A failed statement on Turso does not stop the rest of a batch, so a rebuild that dropped the old table could erase supplier and catalog links if two instances booted together or the copy failed.
- **Left alone.** SSO, `pf_session`, the ledger triggers, webhook drain, UBL/Peppol, and OCR/PDF. Those last two are follow-ups. OCR/PDF is Sprint 7b, built on `createSupplierInvoice`.

## Sprint 7b — PDF invoice upload, OCR proposals, finance inbox

**Date:** 2026-10-08

**Goal:** Let finance upload a supplier-invoice PDF, review an OCR proposal with a match preview, and post or reject it through the Sprint 7a invoice service.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/54 (#54).

**Merge SHA:** `cdefb448106f0c5a52d583e9abe69f02facc8802` (squash-merged).

**Status:** merged.

### Done when

- Finance and admin can upload one or more PDFs in **Financiële inbox**. `POST /api/integrations/invoice-proposals` accepts one PDF under `invoices:write`, with the Sprint 7a key check, rate limit, and `Idempotency-Key`.
- The file is a real PDF (`%PDF-`) and at most 4 MiB. The bytes sit in `invoice_proposal_files`, keyed by proposal id. List and detail queries do not read that table. Download is only the finance or admin PDF route.
- Extraction is behind `INVOICE_OCR_PROVIDER=gateway` and `INVOICE_OCR_MODEL`. Unset means upload is disabled in the UI and **503** `ocr_not_configured` on the API. Tests use a fake provider and do not call the network.
- A proposal is not an invoice. It matches vendor and PO when it can, suggests when it cannot, and previews the 3-way match and duplicate check with `createSupplierInvoice({ dryRun: true })`.
- Approve posts through `createSupplierInvoice`. Edit-then-post keeps the OCR snapshot and audits the diff. Reject requires a reason, keeps the PDF, and posts nothing.
- The uploader cannot post their own proposal, and neither can the user who created the API key that uploaded it, unless `INVOICE_PROPOSAL_SOD=off`. `off` is for a single-person tenant only.
- Compliance events: uploaded, extracted, edited, posted, rejected. Post and reject each enqueue their webhook in the same transaction as the status change (`invoice_proposal.posted`, `invoice_proposal.rejected`). Posting also writes `invoice.created` because it calls `createSupplierInvoice`. `invoice.approved` stays on payment approval.
- Post and reject update the row only while `status = 'proposed'`. A second writer gets **409** `proposal_not_open` and does not create another invoice.
- A guessed vendor or PO (suggested, ambiguous, or vendor taken from the PO) is not stored as the chosen id. The inbox highlights it and the reviewer picks one.
- Net plus VAT must equal gross, and the lines must equal net, before post. A short reason can override those two checks only, and the reason is on the posted audit event.
- The inbox list is paged (default 50, max 100, `offset`, `has_more`, Vorige/Volgende in the UI) and does not run a live match preview per row. UI uploads are limited per user (default 10 per minute), counting the attempt before OCR so a failure or an in-flight call uses a slot. OCR calls time out (default 20s, capped so two attempts plus a 1s backoff fit in 60s) and retry once. `maxDuration: 60` is only on the PDF upload function.
- Dutch labels, EUR formatting, and comma amount entry. Docs name the env vars, the size cap, and the disabled state. `npm test` is green.

### Decisions

- **Storage.** Private BLOB in `invoice_proposal_files`, not a column on the proposal row and not Vercel Blob. One Turso database is already the isolation boundary. A Blob token is a second secret that can be copied onto the wrong project. Download stays behind the session and is the only query that reads the blob. 4 MiB keeps the raw upload under the usual serverless body limit and the base64 Turso pipeline body near 5.4 MiB. The same cap applies to local SQLite. A 4 MiB upload and download on a Vercel preview plus Turso was not run from this environment.
- **OCR.** A vision model through the Vercel AI Gateway (`generateText` + `Output.object`, PDF sent inline) beats shipping Tesseract for invoices that are not clean scans. The provider is env-configured and fail-closed. Each attempt aborts after `INVOICE_OCR_TIMEOUT_MS` (default 20000). The ceiling is 24500 so two attempts, a 1 second backoff, and about 10 seconds of other work stay inside the 60 second upload limit. A higher setting is clamped. Tests may read `ocrCallLimits`. They do not call the gateway.
- **Duration.** Vercel’s `maxDuration` is per function file, and this app is one Express process. Rewrites cannot choose by HTTP method. `application/pdf` posts to `/api/invoice-proposals` and `/api/integrations/invoice-proposals` run `api/invoice-proposal-upload.js` (`maxDuration` 60, same app, original URL). Every other `/api` route stays on `api/index.js` with the platform default.
- **No second pipeline.** The match preview runs before the approve lock. Inside the lock, `createSupplierInvoice` matches once. The inbox list uses the preview stored at upload and does not preview every row again. Post uses `source: ui` even when a key uploaded the PDF, because the poster is the signed-in user. The key remains the actor on the upload compliance rows.
- **Upload limit.** A signed-in attempt is inserted in `invoice_proposal_upload_attempts` before OCR and is counted even when OCR is still running or fails. API-key uploads already increment the key window at authentication, before OCR.
- **Segregation.** Default `enforce`. It blocks the session uploader and the user who created the uploading API key. The key itself cannot approve. `INVOICE_PROPOSAL_SOD=off` is only for a tenant with one person. Reject is allowed for the uploader; the control is on posting.
- **Webhooks.** `invoice_proposal.posted` and `invoice_proposal.rejected` are written in the same transaction as the status change. Posting also enqueues `invoice.created` from the invoice write. Posted proposals do not enqueue `invoice.approved`. That event still fires later if AP approves the invoice for payment.
- **Claim.** Post and reject take a write lock (`BEGIN IMMEDIATE`) and update only `AND status = 'proposed'`. Zero changed rows is **409** `proposal_not_open`, before an invoice insert on post. On local SQLite the lock attempt does not block the process; a busy result is retried so the writer that holds the lock can finish.
- **Left alone.** Email ingestion, Peppol/UBL, auto-post, webhook cron, SSO, and `pf_session`.

## Sprint 8.0 — Transaction isolation and preview database

**Date:** 2026-10-08

**Goal:** Concurrent requests on one warm instance never share an interactive transaction. A Vercel Preview deployment uses its own database or refuses to serve. A guarded check can remove a leftover `invoice_proposals.pdf_bytes` column without rebuilding the table.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/55 (#55). Base was `main` at `cdefb448106f0c5a52d583e9abe69f02facc8802`.

**Merge SHA:** `ca4eb1372ffee56215726b30d4a53a2acb020603`

**Status:** merged.

### Done when

- Two concurrent `transaction()` calls on one Turso HTTP client use different batons. A statement issued outside any transaction is not sent on an open baton. Rolling one transaction back does not roll the other back.
- `sqliteAdapter.js` has the same isolation: a second async transaction is not a savepoint of the first, and a statement outside the open transaction does not read its uncommitted rows.
- Call sites of `prepare`, `exec`, `transaction`, and `immediateTransaction` are unchanged.
- `VERCEL_ENV=preview` opens `TURSO_PREVIEW_DATABASE_URL` only. Missing preview settings, or a preview URL equal to the production URL, return **503** and a log line. `GET /api/health` includes the reason. Production and local dev keep today's database selection.
- `npm run db:seed:preview` loads the existing demo data and does nothing the second time. It refuses when the target is not a configured preview database.
- A read-only diagnostic reports whether `invoice_proposals.pdf_bytes` is still present. The repair copies bytes into `invoice_proposal_files` and then runs `ALTER TABLE invoice_proposals DROP COLUMN pdf_bytes`. Dry-run is the default. It aborts without dropping the column when the copy does not account for every row.
- [DEPLOY_MANUAL.md](DEPLOY_MANUAL.md) names the preview database and the env vars per Vercel environment. `npm test` is green.

### Decisions

- **Per-transaction `AsyncLocalStorage`, not a process-wide mutex.** libSQL HTTP already isolates an interactive transaction by its baton. A warm Fluid instance should run those streams in parallel. A mutex would queue every statement behind the open transaction and fight the 5 second interactive cap. Each `transaction()` stores its own baton and nesting count. Statements with no store send no baton and close the stream, so they cannot join someone else's transaction. Nesting in the same async call still uses `SAVEPOINT pf_tx`.
- **SQLite serializes instead of opening a second connection.** better-sqlite3 has one connection, and an in-memory database cannot be shared with a second connection. A foreign transaction waits, and that wait ends with `sqlite_transaction_timeout` after 15 seconds. A statement from outside the current async store waits until the open transaction commits or rolls back, so it is not executed inside it. The synchronous return value is unchanged when no foreign transaction is open.
- **Preview seed is batched.** `insertDemoData` writes in non-interactive batches of 40 statements (`BEGIN` … `COMMIT` in one pipeline on Turso) so a preview load does not hold one interactive transaction across every insert.
- **Preview fail-closed.** Preview reads `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN`. Those two are enough: a missing production URL does not 503. When a production URL or `TURSO_AUTH_TOKEN` is visible (including the copy `vercel:customer` writes onto Preview), the normalised host and the token are compared. Scheme, path, and query are ignored, and a legacy `name.turso.io` host matches the regional `name.<region>.turso.io` host. The escape hatch `ALLOW_PREVIEW_PRODUCTION_DATABASE=allow` applies only when no valid preview database is configured, and it is logged as an error. Preview never falls through to local SQLite. On `new-p2p-indirect` before this sprint, Preview had no Turso variables, so those deploys (including 7b `f94a732` and `2496b85`) returned 503 and did not open production.
- **Follow-ups, not fixed here.** A Hrana `base_url` is used as the next fetch URL and should have the pipeline path appended. A `close` that fails after a successful `COMMIT` is reported as a transaction error. A failed `BEGIN` can leave the server stream open until Turso expires it. A Turso `batch()` pipeline can commit a partial chunk if a statement in the middle of the pipeline errors. The rest of that pipeline still runs, so a later statement is not a rollback of the earlier ones.
- **Preview seed is not `npm run seed`.** The destructive wipe stays the local demo command. The preview command skips when `elena.rostova@company.com` is already present and refuses when the database has other users or departments.
- **Leftover column.** No startup migration drops `pdf_bytes`. An admin `GET` is metadata only (`PRAGMA` and counts). The repair copies bytes and drops the column in the same transaction. The script is read-only unless `--apply`. `--turso` targets `TURSO_DATABASE_URL` and does not open a local file. It was not run against a customer database.
- **Peter, 2026-10-08.** The Preview/Prod split is this sprint. The other sourcing decisions are recorded in [SOURCING-PLAN.md](SOURCING-PLAN.md) and bind 8a–8d. They are not built here.
- **Left alone.** Sourcing schema, portal, mail, CORS, webhook cron, and production request behavior apart from transaction isolation.

## Sprint 8a — Data model and buyer RFQ authoring

**Date:** 2026-10-08

**Goal:** Procurement can create, edit, and cancel RFQ drafts from scratch or from an approved requisition. Drafts hold lines, buyer PDFs, invitees (no links yet), weights, and evaluators. Nothing is visible to suppliers yet.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/56 (#56). Base was `main` at `ca4eb1372ffee56215726b30d4a53a2acb020603`.

**Merge SHA:** `b2d2b01e18109946d489d4a5080a999775671da4` (squash-merged).

**Status:** merged.

### Done when

- A draft can be created from scratch and from an approved PR, and the PR's default supplier 1 is not copied.
- The source PR cannot be converted while the RFQ is not cancelled (`409 requisition_in_sourcing`). Cancelling the RFQ unlocks it.
- Requester and approver get 403 on `/api/sourcing/*`. No cookie gets 401. A procurement user who is not the owner gets 403 on edit.
- Weights must add up to 100. More than 50 lines or 20 invitations returns 400. Amounts are integer cents.
- When `SOURCING_ENABLED` is unset, the API returns `503 sourcing_disabled` and the nav item is hidden.
- Applying the schema twice changes nothing and drops nothing. A pre-sourcing database keeps its rows.

### Decisions

- **Scope.** [SOURCING-PLAN.md](SOURCING-PLAN.md) §8 Sprint 8a, with the 2026-10-08 (Peter) block in §10 where it overrides earlier text. PDF attachments only. Limits 50 lines, 20 invitations, 10 files × 4 MiB. No supplier accounts, no public tenders, no portal, no magic links, no bids, no comparison, no award, no mail, no CORS.
- **Schema.** The full §4 block is appended to `schema.sql` as `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `CREATE TRIGGER IF NOT EXISTS`, including the bid and award tables later sprints will fill. No `ALTER` and no `DROP` of existing data tables. Money is integer cents. Applying the block twice changes nothing.
- **Status machine.** `sourcingStatus.js` encodes the whole graph and fails closed. The only transition this API performs is `draft` → `cancelled`. A body that names another status is **409** `invalid_transition`. `publishBlockers` is implemented for 8b and is not exposed as a route. The publish button on the screen stays disabled, with the note that publishing is available in 8b.
- **Invitations.** Never copied from requisition lines. `estimated_supplier_id` defaults to supplier 1 in the requisition writer, so copying it would invite the wrong vendor. The buyer invites active suppliers explicitly. A non-active supplier is **400** `supplier_not_active`.
- **Flag.** `SOURCING_ENABLED` is off unless the value is `1`, `true`, or `yes` (case-insensitive), matching the other deployment flags. Unset, empty, `0`, `false`, and `no` stay off. The router checks it on each request. Session auth runs first, so a call with no cookie is **401** whether or not the flag is on. A signed-in caller gets **503** `sourcing_disabled`. The nav item is hidden when `GET /api/sourcing/me` does not return `canSee`.
- **Roles.** The router is `procurement`, `admin`, and `finance`. Finance writes are **403** `read_only`, including target prices. Edits are the owner or an admin. Requester and approver never reach the router (**403**). An evaluator who is not one of those three roles does not get the screen in 8a; scoring is 8c.
- **Requisition lock.** `convertRequisitionToPurchaseOrders` refuses with **409** `requisition_in_sourcing` while a non-cancelled event points at that PR. The check is the row, not the flag: turning the flag off later does not unlock the PR. Cancelling the draft removes the lock. Detail JSON gains `sourcing_event` only when the flag is on and such a row exists, so the requester can see the banner without calling `/api/sourcing`. With the flag off the key is absent and the requisition payload is unchanged.
- **Files.** Metadata in `sourcing_files`, bytes in `sourcing_file_blobs`. List and detail SQL never select the blob table. Download is the only read. Checks reuse the 7b helpers: `Content-Type: application/pdf`, `%PDF-` magic, 4 MiB cap (`SOURCING_PDF_MAX_BYTES`, clamped like the invoice cap). The active cap stays 10 (`removed_at IS NULL`). Removing a file while the RFQ is still `draft` deletes that `sourcing_file_blobs` row in the same transaction. The file metadata and the `FILE_REMOVED` audit row stay. Download of a removed file is **404** `file_not_found`. `bytes` is `NOT NULL` and `sourcing_file_blobs_no_update` rejects UPDATE, so the row is deleted rather than nulled. Remove is draft-only, so a later status does not drop blobs through this route.
- **Architect, on #56.** Anonymous callers stay **401** before **503**. Auth runs first, so they cannot learn whether the flag is on. Draft-only cancel stays for 8a; cancel from `published` is 8b (with an invitee notice), and cancel from `closed` or `evaluated` is 8c. No supplier is copied onto invitations; the buyer picks them. `SOURCING_ENABLED` keeps accepting `1`, `true`, and `yes`.
- **Numbers and money.** `RFQ-YYYY-NNN` via `nextDocumentNumber` kind `rfq`. Create uses `BEGIN IMMEDIATE`, so a second writer waits for the lock instead of failing with `SQLITE_BUSY_SNAPSHOT`. A UNIQUE collision or a busy/locked error retries that transaction up to 3 times, with a short backoff, and recomputes the number each time. After that the API returns **409** `event_number_conflict` and the message "Could not allocate an RFQ number." The client does not see the SQLite text. A naive `YYYY-MM-DDTHH:mm` deadline is Europe/Amsterdam; a `Z` or numeric offset is stored as UTC. Weights omitted stay 70/15/15. If any weight is sent, all three are required and must sum to 100. A comma amount is converted in the client with `toCents`; the server accepts integer cents only.
- **Transaction budget.** [SOURCING-PLAN.md](SOURCING-PLAN.md) §6.1 budgets about 25 statements per interactive transaction. A draft save at the caps (50 lines and 20 invitations) used to be about 135, because each line was its own insert and each invitation wrote its own compliance and audit rows. The save now uses one multi-row insert per table, chunked at 900 bound variables, and one compliance row per save (`SOURCING_EVENT_CREATED` / `SOURCING_EVENT_UPDATED`) with the counts and a sha256 of the lines and of the invitations. The tested budget is ≤ 25, not a fixed 7 and not a 7–13 band. A create whose insert returns `lastInsertRowid` is seven prepared statements: the document-number select, the header insert, the lines insert, the invitations insert, the audit insert, the chain-head read, and the compliance insert. A resave is a different, longer transaction and is still under the cap. The Turso pipeline count is a second counter (`SELECT last_insert_rowid()` inside `run()`). Those two counters are not added together, and neither one is "7–13". Resaving the same invitations keeps each invitation id. A test counts prepared statements at the caps on the local adapter and on the Turso HTTP client and asserts ≤ 25. The largest line insert binds 600 values. Per-supplier `SOURCING_INVITATION_CREATED` waits until 8b, when links are minted.
- **Audit.** Readable lines in `audit_logs`. The compliance chain covers create, update (`SOURCING_EVENT_UPDATED`), cancel, file upload, and file remove (`SOURCING_FILE_REMOVED`). Draft invitation rows are summarized on the event compliance row (count plus hash) rather than one ledger row each.
- **Departments.** A buyer who is not an admin can only *choose* their own department (**403** `department_not_allowed`). Sending the department the draft already has is allowed, including when that department is the requisition's and not the buyer's. Carol (Facilities) can therefore resave a draft raised from a Marketing requisition. Changing the department of a requisition-based RFQ is **409** `department_locked`. The editor disables that field. An admin can still move a from-scratch draft to any department that exists.
- **Deadlines and files, nits taken now.** A deadline already in the past is stored and the detail payload warns with `deadline_in_the_past`. Refusing that deadline is enforced at publish in 8b, not on the draft. Active buyer PDFs on one RFQ cannot sum past 40 MiB (**400** `event_files_too_large`); a removed file does not count. Download sets `Content-Security-Policy: frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`. A 500 returns `Sourcing request failed` and the server logs the real error.
- **Invitations.** A later save updates, inserts, or deletes by supplier. An invitation that is still on the draft keeps its id, so 8b can hang a magic link on it. The capped resave stays inside the 25-statement budget.
- **File remove.** The delete runs only when `sourcing_events.status` is still `draft` inside the write. Zero rows because the RFQ is no longer a draft returns **409** `event_state_changed`, and the blob stays.
- **Follow-ups (not in 8a).** Upload rate limit of 10 per minute per buyer (plan §6.3) and refusing a past deadline at publish were left for 8b. Both landed in 8b.
- **Left alone.** The 7b sprint-log row was already merged at `cdefb448` before this sprint, so it was not rewritten. The Turso `batch()` partial-chunk follow-up is recorded on 8.0 and is not fixed here. `vercel:customer` still writes only its three variables.

## Sprint 8b — Supplier portal and sealed bids

**Date:** 2026-10-09

**Goal:** Publishing creates one magic link per invitation. Suppliers submit and revise bids until the deadline in a separate portal. The server keeps prices sealed.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/57 (#57). Base was `main` at `b2d2b01e18109946d489d4a5080a999775671da4`.

**Merge SHA:** `f55f7177cf5514236f3be6454711296193a8d036` (squash-merged).

**Status:** merged.

### Done when

- A submit 1 ms before the deadline is accepted. A submit at or after the deadline gets 409, writes no bid rows, and a direct insert is blocked by the trigger. The late attempt is `SOURCING_BID_REJECTED_LATE`.
- Before the deadline, no buyer endpoint returns a price, total, lead time, or bid file. After the deadline, the owner sees prices and `SOURCING_BIDS_OPENED` is written once per user per event.
- Supplier A gets 404 on B's files and does not see B's bid or private question. Revoked, rotated, expired, and forged tokens return the same 401 body.
- The portal is Dutch and English, on `portal.html`, with no buyer shell. Sealing is enforced by the application.
- Publish, bid submit, revise, close, and cancel at the caps stay within 25 statements.

### Decisions

- **Scope.** [SOURCING-PLAN.md](SOURCING-PLAN.md) §8 Sprint 8b, with §10 (Peter, 2026-10-08) where it overrides earlier text. Magic links only. Email is `none` (copy the link) unless `smtp` is configured. No HTTP mail provider, no supplier accounts, no public tenders. PDF only. Limits 50 lines, 20 invitations, 10 files × 4 MiB, 40 MiB total.
- **Links.** `pfi_<rand>.<tag>`. The tag is the first 16 bytes of HMAC-SHA256(`PORTAL_TOKEN_SECRET`, `pfi:v1:` + rand). The database stores SHA-256 of the full token and a 12-character prefix. A bad tag is rejected before any database write. Lookup is by the hash, then a constant-time compare. Expiry is the deadline plus 30 days. Rotate replaces the hash in place and bumps `token_version`. The plaintext token is returned only on publish and rotate, in the fragment `/portal.html#t=…`, and is not stored. Invitation ids from 8a stay stable.
- **Publish.** `draft` → `published` only when `publishBlockers` is empty. A deadline already past is `deadline_in_the_past`. A deadline under one hour ahead is `deadline_too_soon`. Missing lines, invitations, or weights are blockers. Above € 10.000 with fewer than 3 invitations, the response warns `few_invitations` and still publishes. One `UPDATE … CASE` writes every token. One multi-row compliance insert writes `SOURCING_EVENT_PUBLISHED` and one `SOURCING_INVITATION_SENT` per invitation. The hash-chain trigger sees the earlier rows of that insert.
- **Bids.** Submit and revise are one guarded upsert plus one multi-row line insert. `submission_id` replay returns the first receipt. Withdraw keeps the revisions. A line can be "niet aangeboden". Anything at or after the deadline is 409. The trigger `sourcing_bid_revisions_deadline` blocks a direct insert as well.
- **Close and cancel.** `closeDueEvents` runs at the start of buyer list/detail and portal reads and writes. A list closes the oldest 20 due events. A request that names one RFQ (detail, comparison, bid-file download, questions, answer, extend, cancel, rotate, revoke, buyer file download, and the portal calls for that invitation) closes that RFQ even when older events fill the batch of 20. Each close is its own conditional transaction, and audit, compliance, and `sourcing_event.closed` are written only when a row changed. The clock is the request time. A second call is a no-op. There is no cron in this sprint; the function is what a later tick will call. Cancel from `published` notifies invitees (copy text, or SMTP when configured) and does not put the token in the notice. The portal shows the cancelled state. Cancel from `closed` or `evaluated` stays 8c.
- **Sealing.** `bidPricesVisible` is true only when `now >= deadline_at` and the event was not cancelled before the deadline. `sourcingBidReadModel.js` is the only buyer reader of bid prices, bid lines, and bid files. The portal reads only the caller's own bid. A scan test fails if another `server/src` module names those tables. `provision.js` is exempt: it lists table names for a reset and does not read prices. Before the deadline the buyer sees portal status, `submitted_at`, revision count, and attachment count. After the deadline the owner, an admin, finance, or an evaluator with `coi_status = none_declared` sees prices. The first such view writes `SOURCING_BIDS_OPENED` once. The comparison screen in this sprint is that sealed panel plus the prices after the deadline. The scoring matrix is 8c.
- **Portal.** `/api/portal` is mounted before the global CORS middleware, ignores `pf_session`, and authenticates the bearer token. Responses are `no-store`, `no-referrer`, `nosniff`, `DENY`, and carry no `Access-Control-Allow-Origin`. Downloads add `Content-Security-Policy: frame-ancestors 'none'`. `portal.html` is a second Vite entry with the same CSP and no third-party fonts. Catalogs are NL and EN in `client/src/i18n/parts/portal.js`. The page does not use the buyer `t()` helper.
- **Rate limits.** Portal: 60 requests per minute per invitation, 10 submits per minute, 10 uploads per minute, and 20 failed lookups per 10 minutes per IP hash after the HMAC check. Buyer uploads: 10 per minute per user (plan §6.3). The file cap is checked before the rate window, so an 11th file is still `400 too_many_files` and does not consume the window. A removed buyer file does not count toward 40 MiB. A removed bid file still counts toward the bid's 40 MiB, because the blob is kept.
- **Mail.** `MAIL_PROVIDER` `none` (default) or `smtp`. A missing or invalid SMTP setting skips the send and the buyer still gets the copy-link text. Mail runs after commit. A failure does not roll back the publish. A configured relay is not awaited on the publish request, so a hung relay cannot drop the one-time links. The socket timeout and an overall timeout (8 seconds) destroy the connection. Bodies use CRLF and dot-stuffing. `none` is still awaited, because that path does not touch the network and records `copied` before the response.
- **8a nits folded in.** A Turso `BEGIN` that fails still closes the stream it opened. Create-number retries wait a jittered 100–300 ms instead of 20/40 ms. The 10/minute buyer upload limit is on. The sprint log marks 8a merged at `b2d2b01e18109946d489d4a5080a999775671da4`.
- **Statement counts at the caps** (50 lines, 20 invitations, 10 bid files), one interactive transaction each. Re-measured after the Architect review of #57. Prepared statements, on both the SQLite adapter and the Turso client: publish 6, submit 7, revise 7, close 5, cancel 5. Turso pipeline statements, including each `SELECT last_insert_rowid()`: publish 9, submit 11, revise 11, close 8, cancel 8. All of these are under 25. Unchanged from the first 8b measurement.
- **Architect review of #57 (included in the squash merge).** Extending a deadline after it has passed closes that RFQ first and returns **409** `deadline_passed`. The extend `UPDATE` also requires `deadline_at > now`. A late submit after that extend is refused. Comparison, bid-file download, detail, and the other single-RFQ routes close that id, not only the next 20. Submit uses the same `BEGIN IMMEDIATE` busy retry as create (3 attempts, jitter 100–300 ms). Adding or removing a bid file after submit writes a new revision and recomputes `content_sha256`; removal writes `SOURCING_BID_FILE_REMOVED`. A file change before the first submit does not invent a revision. Declining after a submit withdraws the live bid in the same transaction. A file-only revision does not enqueue `sourcing_bid.submitted`. `POST /api/portal/bids` accepts a JSON body up to 1 MB; other routes stay at 100 kB. `X-Forwarded-For` is trusted only when Express `trust proxy` is on (Vercel, or `TRUST_PROXY=1` / `true` / `yes`). Express sets the portal CSP, including `frame-ancestors 'none'`, when it serves `portal.html` outside Vercel. Revoked or expired lookups write one audit row per request until the rate limit, then one aggregated row, then nothing. Portal 4xx messages are Dutch. A 500 stays `Portal request failed`. Nothing from this review was left as a log-only follow-up.
- **Webhooks.** `sourcing_event.published`, `sourcing_event.closed`, `sourcing_event.cancelled`, and `sourcing_bid.submitted`. The bid payload is event number, supplier code, supplier external id, revision, `submitted_at`, and `content_sha256`. No amounts.
- **Flag.** Unchanged from 8a. Off unless `SOURCING_ENABLED` is `1`, `true`, or `yes`. Portal calls then get **503** `sourcing_disabled`. A missing `PORTAL_TOKEN_SECRET` (shorter than 32 characters) is **503** `portal_not_configured` on publish and on the portal. A 500 is `Sourcing request failed` or `Portal request failed`.
- **Follow-ups (not in 8b).** Q&A-answer mail, bid-receipt mail, and award notices are 8d, with the HTTP mail provider. The scoring matrix, award, and cancel from `closed` or `evaluated` are 8c. `POST /api/sourcing/tick`, `sourcing:read` / `sourcing:write`, the global CORS allowlist, and the demo seed are 8d. Sealing is still application-level: anyone with the Turso token can read the rows. Encryption at rest stays later. Old rate-window rows are not purged. The Turso `batch()` partial-chunk follow-up stays on 8.0.
- **Left alone.** `vercel:customer` still writes only its three variables. The new env vars are manual, like the webhook and SSO settings.

## Sprint 8c — Comparison, scoring, award, and POs

**Date:** 2026-10-10

**Goal:** After the deadline, buyers compare bids, score them, and propose a full or split award. The award goes through the existing approval chain with segregation of duties and becomes purchase orders through the existing convert.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/59 (#59), merged. It carried the security hardening and role-gate work from the same branch. Draft [#58](https://github.com/pesl98/new_p2p_indirect/pull/58) was closed, superseded by #59.

**Merge SHA:** `2d50c015f3f581843c78e98b292e05515e3dd428` (squash-merged).

**Status:** merged.

### Done when

- The matrix marks the lowest price per line and the lowest complete total. Incomplete and withdrawn bids are handled. Scores are deterministic and match the formula in the sourcing plan (§8.1). `sourcingScoring.js` is pure and has a table of cases.
- A non-lowest award, or one with an expired bid validity, without a reason of at least 10 characters gets 400 `award_reason_required`. The database CHECK rejects a direct insert too.
- A split award produces one award requisition. "Bestelling(en) aanmaken" yields one PO per awarded supplier at the awarded prices, each PO carrying `award_id` (unique per award and supplier), with the RFQ number in the PO notes. "Done" means every awarded supplier has exactly one PO. A repeat call is an idempotent 200.
- The owner, the proposer, and any evaluator who declared a conflict are excluded when the chain is built. A step that resolves to an excluded user goes to the next user with the same role (a department head who is not role `approver` falls back to the department's approvers), then escalates (approver, procurement, finance, admin). When nobody is left the proposal fails closed with 422 `sod_no_alternate_approver` and leaves no rows. None of them can decide the award: not directly, not as the delegate or the delegator of a step, not through a delegation they created, and not as an admin. All of those are 403 `sod_award_self_approval`.
- Final approval releases the source PR's commitment and commits the award total in the same transaction, so the department is charged the awarded amount and not estimate plus award. A budget failure rolls the release back. A rejection leaves the event `evaluated`, the source PR locked, and no POs.
- The compliance report builds the expected chain with the same exclusions, so award PRs raise no false `wrong_approver`. New findings: `sourcing_award_self_approval`, `sourcing_award_not_lowest` (info), `sourcing_bid_after_deadline`.
- Statement counts at the caps (50 lines, 20 suppliers, split award, total above € 10.000), counted as a Turso interactive transaction costs: every prepared statement, one `SELECT last_insert_rowid()` per INSERT, and BEGIN and COMMIT (`sourcingAwardBudget.test.js`). Propose 19 (was about 230), evaluate 8, approval 11, 11 and 23, PO chunks of two suppliers 23 and a final completion 10. The final approval of an award whose RFQ came from a source requisition is 23 at every size (it was 32), and the test holds it to 24 (2 lines × 2 suppliers and 50 × 20). Every transaction is at most 25; the award is at most 23. Not measured on a Turso preview yet; the plan asks for that after the preview database split.

### Decisions

- **Scope.** [SOURCING-PLAN.md](SOURCING-PLAN.md) §8 Sprint 8c, with the 2026-10-08 (Peter) decisions: manual "Bestelling(en) aanmaken" after award approval, no draft PO state, SoD threshold € 1.000, a minimum of 3 quotes above € 10.000 stays a warning only.
- **Modules.** `sourcingScoring.js` (pure), `sourcingEvaluationService.js` (comparison, COI, scores, "Beoordeling afronden", owner reassignment), `sourcingAwardService.js` (proposal, read, PO creation, approver snapshot), `sourcingApprovalHooks.js` (called from `decideApprovalStep` inside its transaction). `buildApprovalSteps` and `insertApprovalChain` take `excludeUserIds`.
- **Routes.** On `/api/sourcing/events/:id`: `POST coi`, `POST scores`, `POST evaluate`, `POST owner` (admin), `GET award`, `POST awards`, `POST purchase-orders`. `GET comparison` now returns the matrix and scores when prices are visible. `GET /api/approvals/award-snapshot/:requisitionId` serves the frozen snapshot to the approval chain and to procurement, finance, and admin. Finance stays read-only except for `coi` and `scores`.
- **Evaluation.** COI can be declared while the RFQ is `published` or `closed`. The owner declares too; the owner gets an evaluator row for that purpose. "Beoordeling afronden" needs at least one submitted bid. A pending COI or a bid without any score blocks it unless the owner gives an override reason of at least 10 characters, which is recorded on `SOURCING_EVENT_EVALUATED`.
- **Award.** The proposal runs in one `immediateTransaction`. The unique index on open awards backs the precheck, so of two concurrent proposals one gets 409 `award_already_open`. Every RFQ line must be awarded. A full award goes to one supplier that quoted every line; a split award needs at least two suppliers. Every awarded supplier must be active. The snapshot (matrix, scores, lowest markers, chosen lines) is stored once and never recomputed.
- **Review round 1 (NACK at fd38c34).**
  - **B1.** The award stores the RFQ owner at proposal time (`sourcing_awards.owner_user_id`, also in the snapshot) next to `proposed_by_user_id`. The chain excludes both. The guard in `decideApprovalStep` looks at the deciding user, the step's assigned approver, both sides of a delegation, and whoever created that delegation. The compliance report builds the expected chain with the same list and flags a proposer on a step.
  - **B2.** `convertRequisitionToPurchaseOrders` (and so `POST /api/purchase-orders/from-requisition`, with or without `supplier_mappings`) refuses an award requisition for every role with 409 `award_requisition_via_sourcing`. Only `POST /api/sourcing/events/:id/purchase-orders` converts it, from the awarded suppliers and prices. `purchase_orders.award_id` is new, with unique `(award_id, supplier_id)`.
  - **B4.** The proposal resolves the approval chain before the write transaction and writes the requisition lines, approval steps, and award lines as multi-row INSERTs (three history rows in one statement). The PO conversion works in chunks of two suppliers, each its own idempotent transaction (`INSERT … WHERE NOT EXISTS` plus the unique index), for about 10 seconds per request, and returns `{ done, remaining }`. The screen calls again while `done` is false. The requisition is marked `converted_to_po` only when `remaining` is empty.
  - **B5.** An RFQ can be cancelled from `closed` and `evaluated` as well. In the cancel transaction (`BEGIN IMMEDIATE`) the UPDATE refuses an RFQ with an approved award, and a pending award is rejected together with its requisition and its open approval steps. After that nobody can approve it, and the source requisition is no longer locked. The invitee notice is the same text as 8b and carries no link or token. `sourcing_event.cancelled` is enqueued for every cancel that is not from draft.
  - **Prices.** `GET /events/:id/award` and the approver snapshot use the comparison screen's rule plus the approval chain: admin, finance, the owner (at proposal time or now), clean evaluators, and approvers in the chain see prices. A declared conflict always hides them, and so does being a colleague buyer who is none of those. Hidden means no amounts, no supplier names on lines, and a snapshot with only the weights.
  - **Locks.** Final approval and every PO chunk run under `BEGIN IMMEDIATE` with `withBusyRetry` (`busyRetry.js`, 3 attempts, 100–300 ms). A lock that stays busy is 503 `busy` with `Retry-After`; `SQLITE_BUSY_SNAPSHOT` is 409 `busy_snapshot`. A second decision on a decided step is 409 `approval_already_decided`.
  - **Fiscal year.** `currentFiscalYear()` is called where the year is used; no module keeps it in a constant (a test scans for that). `bootstrapOrgHelp()` replaces the frozen help constant.
  - **Department head's own requisition.** Chains for new and submitted requisitions and for contract renewals are built without the requester. A step that was already assigned to the requester is re-routed to the next eligible approver when someone tries to decide it (outcome `rerouted`, audited `APPROVAL_REROUTED`) instead of a 403. Awards keep the 403.
  - **Sign-in limit.** The limiter keys on address plus a hash of the e-mail (10 tries per 15 minutes), with a generous cap per address (300). With `TRUST_PROXY` off every visitor shares the proxy's address, so the address alone is no longer the lock; `X-Forwarded-For` is never read. The table is bounded.
  - **Smaller.** The renew and register buttons on the contracts screen are hidden for roles the server refuses. `reassignOwner` tests for an open award inside its transaction and in its UPDATE.
- **Review round 2 (re-review at 100a169).**
  - **Final approval with a source requisition: 32 → 23 statements.** `loadAwardByRequisition` reads the award, its event, the source requisition, the conflicted evaluators, and the deciding user's role in one query. Releasing the source commitment is one UPDATE. Its history row is part of the award's own audit INSERT (the `AWARDED` and `SOURCING_SOURCE_REQUISITION_SUPERSEDED` rows are one statement), and the release is recorded in the single `SOURCING_AWARD_APPROVED` compliance row (`source_requisition_superseded: { source_requisition_id, pr_number, released_cents }`) instead of a second compliance row. The audit row for the source requisition is unchanged.
  - **Fallback routing.** `buildApprovalSteps` remembers who is on the chain. A fallback never picks someone who already has a step, and a later step does not pick a user that an earlier fallback chose (award chain `[6, 6, 4]` is now `[6, 4, 5]`; a requisition `[3, 3, 4]` is `[3, 6, 4]`). If nobody else is left the old behaviour stays; an excluded user is always replaced, and with nobody at all the step fails closed. With no exclusions the chain is exactly what it was.
  - **Owner change in the gap.** The proposal re-reads the owner, department, and row version in the guard query of its own transaction and answers 409 `event_state_changed` if any moved, so a chain built for the old owner cannot be stored.
  - **Parallel PO callers.** `replayed` is true only when nothing new was written and the list is complete. A caller whose chunk a parallel caller already wrote gets `done: false, replayed: false` with the list so far. PO numbers are `MAX + 1` read inside the chunk's `BEGIN IMMEDIATE`, so a skipped supplier takes no number; a test checks the numbers are 1..n with no gaps.
  - **`api/index.js` `maxDuration` is 30 s** in `vercel.json` (the chunk budget is about 10 s, and a chunk can start just before it ends). A test ties the two.
  - **`/comparison`.** A declared conflict hides prices from finance and admin as well (`actorMaySeeBidPrices`), the same rule as `/award`. The bid-file download uses the same function.
- **Deviations from the plan, on purpose.**
  - The owner is excluded from the chain for every award, not only above the threshold. Since the 2026-10-10 hardening a requester cannot decide their own requisition at all, and the award PR's requester is the owner, so a chain that resolved to the owner would deadlock. `SOURCING_AWARD_SOD_THRESHOLD_CENTS` (default € 1.000) therefore only scopes the detective finding `sourcing_award_self_approval`.
  - `createRequisition` was not extracted from `routes/requisitions.js`. The award service inserts its requisition directly with the same columns and audit rows. The extraction is a later refactor that does not change behaviour.
  - The convert role gate (procurement or admin) applies to every PR from the hardening work; for award requisitions the old convert is now refused altogether (B2).
  - Evaluators who are not procurement, admin, or finance cannot reach the sourcing screens, as in 8a. Evaluator COI and scoring work for those three roles only.
- **Not in this sprint.** The per-user "evaluator sees only their event" access for requesters and approvers, auto-convert on final approval, and losing-bidder notices stay open (see §10 of the plan). The webhook `sourcing_event.awarded` is enqueued in the approval transaction and carries the award total and per-supplier totals in cents.

## Sprint 8d — Hardening, email, integrations, demo seed, and docs

**Date:** 2026-10-11

**Goal:** Sourcing is ready for one customer. Invites go out by email, with copy-link as the fallback. Integrations, an optional tick, the demo seed, and the docs land here.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/71 (#71).

**Merge SHA:** `fcf7b9bab801a735823092c631123497921cf388` (squash-merged).

**Status:** merged.

**Tests:** 763 passing (`npm test` at the squash merge).

### Done when

- With `MAIL_PROVIDER` unset, every flow works through copy link. With `smtp` configured, mail is sent after commit and a failure does not roll back the business write.
- A key without `sourcing:read` or `sourcing:write` gets 403. Sealing applies to keys.
- A tick without the secret gets 401. Global CORS is limited to `APP_BASE_URL`.
- The demo seed creates the three sample RFQs. Docs name every env var.

### Decisions

- **Mail.** `sourcingMail.js` is the only sender for RFQ mail. `runMailAfterCommit` runs the send after the business transaction. On Vercel it is kept alive with `waitUntil`; with provider `none` or in tests it is awaited. Failures are written to `sourcing_mail_log` (kind, status, provider; no text, address or link) and logged by code only. New mail: Q&A answer (private to the asker, shared to non-declined invitees), bid receipt (no amounts, none on a replay or a late bid), award outcome (no amounts, no links).
- **Outcome.** `POST /api/sourcing/events/:id/outcome` is owner or admin, only on an `awarded` event, idempotent by a conditional update. It audits, writes a compliance event, and mails every bidder. The portal `outcome` is null until it is shared; a winner sees own lines and prices, others only `awarded: false`. This resolves the open losing-bidder question as "the buyer decides when to share".
- **Integrations.** Scopes `sourcing:read` and `sourcing:write`. Sealing applies to keys through `loadMachineBids` in the bid read model (the only module that names bid tables). A draft is created for the key's owner (procurement or admin) and is idempotent on `external_id` through `integration_sourcing_links` (a new table; the entity-links table is not rebuilt) plus `Idempotency-Key`. No publish, award, or cancel for a key. Responses carry no contact emails, links, or tokens.
- **Tick.** `/api/sourcing/tick` is exempt from the session and needs `CRON_SECRET` (constant-time compare). It closes up to 50 due RFQs and drains the outbox. Not scheduled by default.
- **CORS.** The allowlist is `CORS_ORIGINS` plus the origin of `APP_BASE_URL`. Denied origins are logged once each. Development with an empty allowlist stays open.
- **Demo seed.** `sourcingDemoSeed.js` is called from `npm run seed`. RFQ 3 goes through the real services (evaluate, propose, approve, convert). Bids are written while the RFQ is still open, then it is closed, because a database trigger refuses a bid after the deadline.
- **Docs.** Deploy manual env table and a go-live checklist (8.11), system manual, onboarding walkthrough.
- **Not verified here.** 4 MiB portal upload and deadline-rush concurrency still need a Vercel preview check.
- **Peter's earlier decisions** that bind this sprint: Peter's 2026-10-08 decisions that bind this sprint: email is `none` (copy link) by default plus optional `smtp`, no HTTP mail provider yet. Public tenders stay out of scope. Losing-bidder notices stay open (default: the buyer decides). Retention and the pricing tier stay open. CORS allowlisting and the webhook cron are this sprint, not 8.0.

### Review round 1 (NACK at 763d066)

- **B1 duplicate webhooks.** The outbox claim is now a lease: one `UPDATE … SET attempt_count = attempt_count + 1, next_attempt_at = now + timeout + 30 s WHERE id = ? AND status = 'pending' AND attempt_count = ? AND next_attempt_at <= now`, and a row is sent only when `changes = 1`. A dispatcher that dies leaves a row that becomes due when the lease ends. `closeDueEvents` takes `kick: false`; the tick closes without a background send and drains the outbox itself, so there is one sender per tick. Test: a 400 ms receiver and three parallel ticks deliver each event exactly once (`attempt_count = 1`).
- **B2 API create and invite.** The machine create no longer wraps `createEvent` in `runIdempotent`'s outer transaction (that nested deferred transaction caused the 48/84/89-statement pipelines and the `event_number_conflict` under parallel creates). Suppliers are resolved with one query before the transaction (`readInvitations` is batched for the buyer path too). The link row and the idempotency row are written inside the RFQ creation's own `BEGIN IMMEDIATE` and busy/number retry (`afterInsert` hook). The full response is built after commit and stored for replays (`updateIdempotencyBody`). Add-invitees is `addDraftInvitations`, one short immediate transaction. Measured at the caps: create 50 lines × 20 invitees 18, add 20 invitees 14 (limit 25 including BEGIN/COMMIT). Tests: statement budgets at the caps, six parallel creates with distinct numbers, four parallel creates with one external id make one RFQ.
- **S1** The API award read returns approved awards only. **S2** The portal reads `evaluated` and an unshared `awarded` as `closed`. **S3** Read keys check the creator (active procurement or admin) like write keys. **S4** `npm run seed` refuses `NODE_ENV=production` or `VERCEL_ENV=production` without `--force`.
- **S5 Tick.** About 20 s in total: at most 20 closes in about 8 s, each in a busy retry, one failing RFQ is reported in `close_errors` and does not stop the rest, then deliveries until the budget is spent, each send timing out inside what is left (5 s cap).
- **Nits.** Background mail is sent in parallel and each result is logged as it settles (invitations also update `delivery_status` per row). `runMailAfterCommit` swallows and logs any failure while preparing mail after a commit, so a recipient read can no longer turn a committed write into an error. Key actions are audited with the key id (`API key #n` in the actor name, `api_key_id` in the compliance details). `external_id` is unique per API key (`integration_sourcing_links (api_key_id, external_id)`; this table was new in 8d and not yet on main during review, so it was changed in place). A schemeless `APP_BASE_URL` warns at startup. Same-origin requests are not logged as denied CORS origins (`corsDelegate`).
- **Follow-ups from the #59 review.** (a) `approval_requests.policy_version` (NULL = version 1, 2 = requesters, award owner and proposer excluded) is written by `insertApprovalChain` and the award chain insert. The compliance report builds the expected chain by the chain's own version, and no longer adds `wrong_approver` to a step already flagged `self_approval`. (b) The legacy convert-to-PO route uses `BEGIN IMMEDIATE` with busy retry (409 `busy_snapshot`, 503 with `Retry-After`), and re-checks that the requisition is still approved inside the transaction. (c) Re-routing a step around the requester first avoids everyone already on the chain, and falls back to avoiding only the requester when nobody else is left. (d) Fixtures derive the fiscal year and document-number years from the clock. The whole suite also passes with the clock set to January 2027 (checked with a Date shim; 750 tests).

## Security: refuse an insecure SESSION_SECRET

**Date:** 2026-11-20

**Goal:** Refuse to boot when `SESSION_SECRET` is missing, the development default, or shorter than 32 characters. The 503 names which case it is.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/84 (#84).

**Merge SHA:** `d417837d2ae31a736ef9125135889d15377140d5` (squash-merged).

**Status:** merged.

### What changed

- Production, Preview, and any process with `VERCEL` set (including `vercel dev`) refuse to boot when `SESSION_SECRET` is missing, equal to the development default, or shorter than 32 characters. Local `npm run dev` without `VERCEL` and without `NODE_ENV=production` still starts.
- The refusal is **503** `session_secret_insecure`. The message says which case it is: missing, the development default, or too short (fewer than 32 characters). The secret is not in the message. `reason` on the error is `missing`, `default`, or `short`.
- `.env.example`, the README, and the deploy manual say a customer deploy and `vercel dev` need a unique value of at least 32 characters.

### Tests

`server/src/security.test.js` covers a missing secret in production, the development default and a short secret on production and preview, `vercel dev` (`VERCEL` set), a short secret on a local process (still boots), and that each refusal message matches its case and does not contain the secret.

## Security: refuse the demo password outside local

**Date:** 2026-11-20

**Goal:** Refuse the documented demo password and the persona switcher outside local development.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/85 (#85).

**Merge SHA:** `ce8ac561edac6ff84d41a4ce95cba0d92cdb3e1a` (squash-merged).

**Status:** merged.

### What changed

- Login, first-admin bootstrap, user create, and password set refuse the demo seed password on production (`NODE_ENV` or `VERCEL_ENV`), on any non-preview Vercel process, and in a shell with `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` set. Login answers **401** `Invalid email or password`. Setting a password answers **400** `demo_password_forbidden` and writes nothing. The compare is equal-length buffers with `timingSafeEqual`. This path does not log the password.
- Preview still accepts that password when the process opened the preview database. `ALLOW_PREVIEW_PRODUCTION_DATABASE=allow` serves production (`previewDatabase` is false) and rejects it. That decision is computed once, without the configuration error log, and reused.
- Boot refuses `DEMO_PERSONA_SWITCHER` when the process is on Vercel (including `vercel dev`), `NODE_ENV=production`, or `VERCEL_ENV` is `production` or `preview`: **503** `demo_persona_switcher_forbidden`.
- Setting a password rejects more than 72 UTF-8 bytes before bcrypt (**400** `password_too_long`). Sign-in rejects only an input larger than 1024 bytes (**401**), then runs the bcrypt compare, so an existing longer hash can still be checked.

### Tests

`server/src/demoCredentials.test.js` covers production, Vercel, and a Turso shell forbidding the demo password; preview sign-in when the preview database is open; boot refusal for the persona switcher; login still checking a stored password longer than 72 bytes; preview password checks not logging; and bootstrap and password set refusing the demo password before a user row is written.

## Security: refuse the demo seed against a remote database

**Date:** 2026-11-20

**Goal:** Refuse the destructive demo seed when it would open a remote database.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/86 (#86).

**Merge SHA:** `0cc06d3e05c1c32b30bebd31ef7e49b8e29af478` (squash-merged).

**Status:** merged.

### What changed

- `npm run seed` already refused `NODE_ENV=production` or `VERCEL_ENV=production` unless `--force`. It now also refuses Preview, any process with `VERCEL` set, and a shell that still has `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, `TURSO_PRODUCTION_DATABASE_URL`, or `ALLOW_PREVIEW_PRODUCTION_DATABASE` set. `--force` is the only bypass on `npm run seed`. The message names those variables and does not print their values.
- `npm run db:migrate -- --seed` runs that check with an empty argument list before the database is opened, so schema is not applied and `--force` on that command cannot skip the refusal. An intentional wipe is `npm run seed -- --force`.

### Tests

`server/src/seedRefusal.test.js` checks that a Turso shell, preview variables, `VERCEL`, `TURSO_PRODUCTION_DATABASE_URL`, and `ALLOW_PREVIEW_PRODUCTION_DATABASE` are refused without those values appearing in the message. `server/src/provision.test.js` checks that `db:migrate --seed`, including with `--force`, returns before the database is opened and before the seed runs.

## Security: fail-closed first-admin bootstrap

**Date:** 2026-11-21

**Goal:** Close the unauthenticated first-admin bootstrap. `POST /api/auth/bootstrap` must not create an admin on an empty database unless a server-side one-time setup secret is configured and presented.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/87 (#87).

**Merge SHA:** `213855c9208271400b2778ebb818265156803a34` (squash-merged).

**Status:** merged.

### What changed

- The HTTP route stays on the public `/api/auth/*` prefix (an empty tenant has no session) and is fail-closed. `BOOTSTRAP_TOKEN` must be at least 32 characters or the route returns `403 bootstrap_disabled` and writes nothing. A missing or wrong `X-Bootstrap-Token` returns `403 bootstrap_token_invalid`. The compare is SHA-256 digests with `crypto.timingSafeEqual`, so unequal lengths do not throw and do not short-circuit on the raw strings. The token is never logged. A shorter configured value is treated as unset and warned once at startup, without printing it.
- The process does not require the variable to boot. `/api/health` does not read it. When any user already exists the route still returns **409** with the same message as before, whether or not a token is configured, so existing deployments need no new env.
- The token check lives on the route, not in `bootstrapFirstAdmin`. `npm run bootstrap-admin`, `provision:customer`, and `onboard:customer --email` keep creating the first admin by direct database access with no token. Those flows and the operator docs point at the CLI. The HTTP path is documented as optional. The customer CLIs do not set `BOOTSTRAP_TOKEN`.
- Wrong and missing tokens still pass the existing login rate limiters on `/api/auth/bootstrap`.
- A successful HTTP bootstrap still appends `BOOTSTRAP_ADMIN` attributed to the created user.
- The empty-tenant login screen explains that the CLI is the path and accepts the setup token. `bootstrap_disabled` and `bootstrap_token_invalid` map to Dutch.

### Tests

Server tests cover: no token configured (refused, no user, health still ok, no startup warning); missing, wrong, and body-supplied token (`403`, no user, token not logged); a short configured token (refused, startup warning that does not contain the value, health still ok); the correct token on an empty database (admin created, audit row attributed to that user); the correct token after a user exists (409); existing users with no token (409); rate limit on repeated wrong tokens; CLI bootstrap with no token and with a token set in the environment (both create the admin, neither print the token).

`npm test`: 788 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Security: session revocation and inactive login

**Date:** 2026-11-22

**Goal:** Stop a changed or deactivated account from keeping a 7-day `pf_session`, and stop login from confirming that an inactive user’s password is correct.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/95 (#95).

**Merge SHA:** `ab68bbca15e50b9c2abce3c5b5ff83f26250ce86` (squash-merged).

**Status:** merged.

### Findings closed

1. **Sessions were not revoked.** A password change, an admin password reset, deactivation, or a role change left cookies signed earlier valid until the 7-day expiry. `attachSession` already loaded the user and dropped `status = inactive`, but it did not clear the cookie and it did not compare a version, so a role change in particular kept the old cookie working with the new role.
2. **Inactive login was a password oracle.** `POST /api/auth/login` returned **403** `This account is inactive` only after bcrypt succeeded. A wrong password was **401** `Invalid email or password`.

### What changed

- `users.session_version` is an integer, default **1**. `schema.sql` creates it. `migrateUsersAuth` adds `ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1` only when the column is missing, on SQLite and Turso/libsql. A second migrate does not reset a version that has already been bumped. No new environment variable.
- Login, bootstrap, and a successful OIDC or SAML callback embed `sv` in the HMAC payload. Cookies minted before this change have no `sv` and are treated as version 1, so a deploy does not log every current session out.
- Each authenticated request still loads the user (the middleware already did; it is HMAC via `crypto`, not `jose`). It now compares `sv` with `session_version`. A mismatch, a missing user, or `status = inactive` leaves `req.user` unset, returns **401** from the existing session gate, and clears `pf_session`.
- The version increases on `POST /api/auth/password`, `POST /api/users/:id/password`, deactivation (`PATCH /api/users/:id/status` or a status change on `PATCH /api/users/:id`), and a role change. Creating a user does not bump. A self-service change, and an admin resetting their own password, set a new cookie for that response so the tab they used stays signed in. Other sessions of that user stop working.
- Inactive password login is **401** `Invalid email or password`, the same body as a wrong password. bcrypt still runs before the status check. The compliance row can still be `LOCAL_LOGIN_INACTIVE`; that code is not in the JSON. OIDC and SAML already refused an inactive user in `requireActiveUser` and still set no cookie.

### Tests

Server tests cover: a pre-upgrade cookie works until a bump; the old cookie is **401** and cleared after self-service password change, admin reset, deactivation, and role change; the self-change response cookie and an admin’s own reset cookie keep working; a wrong current password does not revoke; inactive login matches a wrong password and still spends bcrypt time; OIDC rejects an inactive user, including a linked subject, with no `pf_session`; applying the migration twice on an existing `users` table adds `session_version` default 1 and does not clobber a later value.

`npm test`: 792 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Security: fail-closed Turso env pair + SESSION_SECRET length

**Date:** 2026-11-23

**Goal:** A half-set Turso URL/token pair must refuse to connect, and the customer CLIs must reject a `SESSION_SECRET` shorter than 32 characters.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/97 (#97).

**Merge SHA:** `baf21e0d8ff7ffb1d9b983034f49a95ba1678bb5` (merged 2026-11-23 08:40 Europe/Amsterdam).

**Status:** merged.

### What changed

- The pair that would actually be selected is fail-closed. Production and a laptop select `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`. `VERCEL_ENV=preview` selects `TURSO_PREVIEW_DATABASE_URL` + `TURSO_PREVIEW_AUTH_TOKEN`. Exactly one of that pair set → `TursoConfigError` (`turso_credentials_partial` or `preview_db_partial`) whose message names the missing variable and does not include either value. `createApp` returns that 503 before opening a database, including `/api/health`.
- Both unset off Vercel is still local SQLite (`PROCUREMENT_DB_PATH` or `server/data/procurement.db`). Both set is still Turso HTTP. Vercel with the production pair entirely unset is still the existing “Turso is required” 503. Preview with the preview pair entirely unset is still `preview_db_unconfigured` and does not open production or SQLite. A complete preview pair still connects to the preview database. Production ignores preview variables, including a half-set preview pair, so a correctly configured production deploy does not fail because a preview variable is present. The `ALLOW_PREVIEW_PRODUCTION_DATABASE=allow` hatch still serves a complete production pair when preview has no valid database of its own.
- A `file:` URL is not a supported tokenless mode. `file:` without a token is the same half-set refusal. Local SQLite stays “both variables omitted”.
- `turso:customer`, `onboard:customer`, and `vercel:customer` reject a `SESSION_SECRET` that is already set and shorter than 32 characters (the same threshold as the server). The value is not printed. The message tells the operator to generate one with `openssl rand -hex 32`, or to unset it so `turso:customer` / `onboard:customer` can mint a 32-byte hex secret. The check runs before any Turso or Vercel call. The server boot refusal for a short secret on Production, Preview, and `vercel dev` is unchanged in threshold and now includes the same generator hint.

### Existing deploys

- A Production or Preview deployment that already has both variables of the pair it uses behaves as before. `/api/health` stays ok.
- On Vercel, a half-set production pair already returned 503 (generic “set both”). The body now names the missing variable. A half-set preview pair already returned 503 (`preview_db_unconfigured`); the code is now `preview_db_partial` and the detail names which preview variable is missing. Neither path opened SQLite on Vercel.
- Off Vercel, a half-set production pair used to open local SQLite. It now refuses. Both unset is unchanged, which is what dev and the test suite use.
- No new required environment variable. This change does not write Vercel env or Turso data. An operator shell that already exported a `SESSION_SECRET` shorter than 32 characters cannot pass it through the customer CLIs until it is replaced. A secret already stored on Vercel is not modified.

### Tests

Server tests cover: both production variables unset → local SQLite; both set → Turso; URL only and token only (including on Vercel Production) → error naming the missing variable and not the value; each preview half → `preview_db_partial` naming the missing preview variable; preview both unset unchanged; a complete preview pair still wins when the production pair is half-set; production ignores a half-set preview pair; the escape hatch still serves a complete production database when preview is half-set; a `file:` URL without a token is refused; `/api/health` is 503 for a half-set pair and 200 for a complete production pair and a complete preview pair; `SESSION_SECRET` under 32 characters is rejected by `resolveSessionSecret`, `turso:customer`, `onboard:customer`, and `vercel:customer` without printing the value or calling Turso/Vercel; 32 characters is accepted.

`npm test`: 807 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Security: database-backed login rate limit

**Date:** 2026-11-24

**Goal:** Replace the in-memory, per-instance login rate limiter with one stored in the customer database, so the limit holds across Vercel serverless instances and cold starts.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/98 (#98).

**Merge SHA:** `c93bcecfacf717ab6cd6a6ed867905ca8369b01f` (squash-merged).

**Status:** merged.

### What changed

- `POST /api/auth/login` and `POST /api/auth/bootstrap` still share one limiter: **10** attempts per 15 minutes for an address plus the normalised email, and **300** per 15 minutes for the address alone. The 429 body is unchanged: `{ "error": "Too many requests, try again later", "code": "rate_limited" }` with `Retry-After`.
- The counters are rows in `login_rate_windows`. `schema.sql` creates the table, and `migrateLoginRateWindows` runs it again from `applySchema`, so `npm run db:migrate` adds it on an existing SQLite or Turso/libsql database. No new environment variable and no manual step beyond that migrate.
- The account key is the client address plus a SHA-256 prefix of the email (trimmed, lower-cased, cut at 254 characters). The address is Express `req.ip`. On Vercel, and when `TRUST_PROXY` is `1`, `true`, or `yes`, that is the `X-Forwarded-For` client. Otherwise the header is ignored. The table stores the hash, not the email.
- A successful password login deletes that email’s account rows on every address. The address window stays. An unknown email, an inactive user, and a wrong password all increment the account window and return the same **401** `Invalid email or password`.
- The first attempt in a process, and the first attempt after each window, deletes rows whose window has ended.
- If the table is missing (deploy before migrate), the process logs once and uses an in-memory window until it exits. Login still answers. The next process start tries the table again.

### Tests

Server tests cover: two limiter instances sharing one database; the window expiring and a later attempt deleting expired rows; success clearing that email on every address while the address cap remains; **429** with `Retry-After` and the same JSON body; unknown, inactive, and wrong-password attempts sharing a bucket and the same 401 body; `X-Forwarded-For` mattering only when trust proxy is on; `applySchema` creating the table on an existing database and running twice; a missing table logging once, falling back per instance, and still answering login.

`npm test`: 817 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Cap active login rate windows at 50,000 rows

**Date:** 2026-11-24

**Goal:** Cap active login-rate rows at 50,000 so a burst of distinct addresses cannot grow the table inside one window.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/99 (#99).

**Merge SHA:** `2d4cac07d642705a91733b95898542142b8aab4e` (squash-merged).

**Status:** merged.

### What changed

- Active rows are capped at 50,000, the same bound as the old in-memory table. Past that, the oldest windows are dropped, so a burst of distinct addresses cannot grow the table without limit inside one window. The squash of #98 landed before this cap.

### Tests

Server tests cover: the 50,000-row cap dropping the oldest windows.

`npm test` on #98: 817 passing. With the active-row cap: 818 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Deploy safety: cross-customer shell guard

**Date:** 2026-11-25

**Goal:** A shell that still holds another customer's Turso URL or a generated secret must not be able to write those values into a different customer, and `vercel env add` must not overwrite a key that is already set unless the operator passes `--rotate`.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/103 (#103).

**Merge SHA:** `f61a11afcd0fb438c9de6a0a380c528c0a1aa3c6` (squash-merged).

**Status:** merged.

### What changed

- `onboard:customer`, `turso:customer`, and `vercel:customer` check the shell before they start a Turso or Vercel process. A `TURSO_DATABASE_URL` whose host is another customer (for example `procureflow-beta…` with `--slug acme`) exits non-zero. The same check applies to `TURSO_PREVIEW_DATABASE_URL` when that variable is set: the host must be `procureflow-<slug>-preview` (or that name plus the Turso organization suffix). Host comparison uses `sameDatabaseHost`, so a regional `*.turso.io` host is the same database. The preview database is not accepted as the production URL.
- `TURSO_AUTH_TOKEN` and `TURSO_PREVIEW_AUTH_TOKEN`, when set, require the matching URL to already belong to this slug and `PROCUREFLOW_SECRET_SLUG` to equal the slug. `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET`, when set, require the same label. The error names the variable and the slug. It does not print the secret, the token, or the URL.
- `PROCUREFLOW_SECRET_SLUG` is an operator-shell label. It is not a deployment variable. The commands do not write it to Vercel. `turso:customer --apply` prints `export PROCUREFLOW_SECRET_SLUG='<slug>'` with the other export lines. `onboard:customer` sets that label on the in-process environment it passes to `vercel:customer` after the shell check has passed, so a first install from an empty shell still proceeds. It also passes `--db` through, so a custom database name is the host `vercel:customer` accepts. `--db` does not change the Vercel project.
- `vercel env add` no longer receives `--force` unless the operator passes `--rotate`. Without `--rotate`, `vercel env ls` is used for names only (the listing is not printed, and values are not read). A key that is already present is reported and left untouched. A missing key is added. If the name listing fails, the command adds nothing.

### Existing deploys

No new required deployment environment variable. The running app on Vercel is unchanged. An operator shell that still has another customer's URL or an unlabeled secret cannot run these three commands until the shell is cleared or `PROCUREFLOW_SECRET_SLUG` matches the slug. Re-running `vercel:customer --apply` no longer replaces a key that is already set. Replacing a database token or `SESSION_SECRET` is `vercel:customer --apply --rotate`.

### Tests

`server/src/customerShellGuard.test.js` checks the host rule, the preview pair, and `SESSION_SECRET` / `PORTAL_TOKEN_SECRET` / `CRON_SECRET` / `WEBHOOK_SIGNING_SECRET` without printing values. The beta URL and the unlabeled secrets exit non-zero before spawn for `onboard:customer`, `turso:customer`, and `vercel:customer`. `server/src/vercelCustomer.test.js` checks that `vercel env add` has no `--force` unless `--rotate` is passed, that an already-present key is skipped, and that a failed name listing does not add or print the fixture secret.

`npm test`: 830 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Deploy 1 offboard safety: dump before destroy

**Date:** 2026-11-26

**Goal:** `offboard:customer` dumps the production database to a file outside the git checkout before `turso db destroy`, removes the full per-environment secret list, and does not mutate without `--confirm-slug`.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/105 (#105).

**Merge SHA:** `e9ec33c59b8e95ef2e4ecc43c707767253e36112` (squash-merged).

**Status:** merged.

### What changed

- Before `turso db destroy`, offboard runs `turso db shell <db> .dump` and streams stdout to a file outside the git work tree. The file mode is `0600`. The default directory is `$HOME/tmp`. `--dump-dir` overrides it. The file name is `<slug>-<UTC timestamp>.sql`. A path inside the checkout is refused before any Vercel or Turso process starts. The dump text is never printed and is not held as one string. A non-zero exit, an empty file, or a spawn error does not spawn `turso db destroy` and the command exits non-zero. If the dump reports that the database is already gone, that is success: no dump file is kept and destroy is not run.
- Env removal is the Deploy 1 list, per target. Production: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT`. Preview: `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT`. A missing key is success. SSO and SMTP keys stay.
- `turso db tokens invalidate` is not called. The preview database is not destroyed. The Vercel project is not deleted. Databases that already share Turso’s default group stay there.
- Without `--confirm-slug` equal to the normalized slug, the command prints the dry-run plan and spawns nothing. The cross-customer shell guard still covers `onboard:customer`, `turso:customer`, and `vercel:customer`, which write secrets. Offboard does not place shell secrets on an argument list. Command output still goes through `redactSecrets`.

### Existing deploys

No new required deployment environment variable. The running app is unchanged. This change is the operator CLI and the runbooks.

### Tests

`server/src/offboardCustomer.test.js` covers a failing, empty, or unstarted dump (destroy is not spawned and the dump text is not echoed), a dump that reports the database is already gone (exit 0, destroy is not spawned), stdout streamed to a mode `0600` file, a dump path inside the work tree (refused, no spawn), an env rm list equal to the per-target table, a missing key counted as success, no `tokens invalidate` argv, and no spawn when `--confirm-slug` is omitted. `server/src/provision.test.js` doc-phrase locks still pass.

`npm test`: 839 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Deploy 1: one Turso group per customer + preview database

**Date:** 2026-11-27

**Goal:** `turso:customer` and the Turso step of `onboard:customer` create or reuse group `procureflow-<slug>` and both classic libSQL databases in that group, and stop when one new group would exceed a known quota. The running app is unchanged.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/107 (#107).

**Merge SHA:** `b476effbca3ee6ddeb1b7222d6732f42cd8900de` (squash-merged 2026-11-27).

**Status:** merged.

### What changed

- Before any create, `--apply` runs `turso group list`. When a quota is present in that output, or the operator passes `--max-groups` / `TURSO_MAX_GROUPS`, and one new group would exceed it, the command exits non-zero and does not create the databases in the default group. `TURSO_MAX_GROUPS` is an optional operator override. It is not a deployment variable. `onboard:customer` rejects `--max-groups` or `--location` with no value before it calls Turso, and it does not print the value.
- The commands create or reuse group `procureflow-<slug>`, then `procureflow-<slug>` and `procureflow-<slug>-preview`, both with `--group procureflow-<slug>`. They never pass `--tursodb`. `--location` is passed only to `turso group create`, and only when the operator sets it. No location is hard-coded. `vercel.json` has no `regions` key.
- A database that already exists, including one that `turso db show` reports in the default group, is reused and reported. It is not moved and not destroyed. The runbooks say those databases stay in the default group until a person recreates them, and that `turso db tokens invalidate` must not be run on that group.
- The plan and the apply report name `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN` for a later Preview step. This command does not mint a preview token and does not write preview env on Vercel. `vercel:customer` is unchanged, including the cross-customer shell guard.
- `turso db tokens invalidate` and `turso db destroy` are not called. Command echoes go through `redactSecrets`. `--apply` still prints the production export lines once, which is how the operator copies them.

### Existing deploys

No new required deployment environment variable. No production database, Vercel env, or Turso database is touched by this change. The running app is unchanged.

### Tests

`server/src/tursoCustomer.test.js` checks that a dry-run lists `turso group create procureflow-acme` and both `turso db create` commands with `--group` and without `--tursodb`, that a known quota exits non-zero before any create, that an existing group and both databases spawn no create, that `--location` is passed only when given and only on group create, and that invalidate/destroy never appear in argv. `server/src/onboardCustomer.test.js` checks the same dry-run commands and that `--location` / `--max-groups` are forwarded only to the Turso step. `server/src/customerShellGuard.test.js` still passes.

`npm test`: 852 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

## Deploy 1 §3.1: per-environment Vercel secrets

**Date:** 2026-11-29

**Goal:** `vercel:customer` writes separate Production and Preview secrets. A production secret is not reused on Preview. Secrets are stored as Vercel sensitive environment variables. `PROCUREFLOW_TENANT` is the slug on both environments.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/113 (#113).

**Merge SHA:** `89cee42b7cf63d7ae93665723bfb9affcbf092ad` (squash-merged 2026-11-29).

**Status:** merged.

### What changed

- Production receives `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from the production database (the shell pair when it already names that database, otherwise `turso db show` and `turso db tokens create`). Preview receives `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN` from `procureflow-<slug>-preview`. Those production names are not copied onto Preview.
- `SESSION_SECRET` is minted independently for each environment. Each value is at least 32 characters. A shell `SESSION_SECRET` that is already set and long enough is used for Production only. Preview always gets a different value.
- Secret rows are `vercel env add … --yes --sensitive`. `PROCUREFLOW_TENANT=<slug>` is plain and is set on Production and Preview.
- The #103 shell guard is unchanged: another customer's Turso URL or an unlabeled generated secret exits before any Turso or Vercel process, and the message does not print the value. Without `--rotate`, `vercel env ls` is names only and an existing key is left untouched. `--rotate` is still the only path that passes `--force`.
- No application or runtime code changed. `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` are still not written by the CLIs. Offboard still removes them when they are present.

### Existing deploys

No production database, Vercel env, or Turso database is touched by this change. The running app is unchanged. An existing customer project keeps the env it already has until an operator runs `vercel:customer --apply` (missing names only) or `--rotate`.

### Tests

`server/src/vercelCustomer.test.js` checks that an empty shell reads the production database and the preview database, that the two `SESSION_SECRET` values differ and are at least 32 characters, that the preview token and URL are not the production ones, that secret adds include `--sensitive` and `PROCUREFLOW_TENANT` does not, that both environments get `PROCUREFLOW_TENANT`, and that `--rotate` is still required before `--force`. `server/src/customerShellGuard.test.js` still refuses another customer's URL before spawn.

`npm test`: 854 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

### Also recorded

#107 was squash-merged on 2026-11-27 as `b476effbca3ee6ddeb1b7222d6732f42cd8900de`. Dependabot squash-merges on 2026-11-29: #108 lucide-react 1.80.0 (`bf3ce9f50a828e080381522d8a02035668dd6fd8`), #112 `@node-saml/node-saml` 5.2.0 (`641f71426b2d2f9cf1ea1ef368353f0000e3f429`), #110 `ai` 7.0.181 (`0d8ebaabdc253c672cd542566f4cfdc1217dabd7`).

## Deploy 1 §3.1: mint portal, cron and webhook secrets

**Date:** 2026-12-01

**Goal:** `vercel:customer` mints `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` per environment, so supplier portal tokens, the sourcing tick, and outbound webhook signing are not left unset after install.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/115 (#115).

**Merge SHA:** `5344c76ec27af8ad2d2185ead3f663dd5cad4ca1` (squash-merged 2026-12-01).

**Status:** merged.

### What changed

- `vercel:customer --apply` mints `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` independently for Production and Preview. Each value is 32-byte hex (64 characters), which meets the consumers: portal tokens reject a secret shorter than 32 characters, the cron route compares a bearer token in constant time, and webhook signing uses the value as an HMAC-SHA256 key. Production and Preview values differ, and they differ from `SESSION_SECRET`.
- The three values are never taken from the shell. They are written with `vercel env add … --yes --sensitive`. Dry-run lists the planned keys and does not print values. Command output goes through `redactSecrets`.
- Without `--rotate`, `vercel env ls` stays names-only and an existing key is left untouched. `--rotate` is still the only path that passes `--force`. A second apply where every key already exists mints nothing and writes nothing.
- The #103 shell guard is unchanged. An unlabeled `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, or `WEBHOOK_SIGNING_SECRET` exits before any Turso or Vercel process and does not print the value.
- Offboard still removes the same keys when they are present. No cron was added to `vercel.json`, and `vercel.json` has no `regions` key. `WEBHOOK_TARGET_URL` and `SOURCING_ENABLED` are still operator-set. No application or runtime behaviour changed.
- `package.json` overrides `cross-spawn` to 7.1.2. Main's audit job is already red: `@vercel/functions` 3.11.4 pulls `cross-spawn` 7.0.6 through `@vercel/oidc`, which is inside GHSA-ghv9-86vm-4v8m (7.0.0–7.0.6). The override is the patched 7.x release. It does not change request handling.

### Existing deploys

No new required deployment environment variable. No production database, Vercel env, or Turso database is touched by this change. The running app is unchanged. An existing customer project keeps the env it already has until an operator runs `vercel:customer --apply` (missing names only) or `--rotate`.

### Tests

`server/src/vercelCustomer.test.js` checks that an empty shell adds all three keys on both environments with `--sensitive`, that the values differ between environments and from `SESSION_SECRET` and are at least 32 characters, that existing keys are not added without `--rotate`, that `--rotate` passes `--force`, that a second apply where every key exists mints and writes nothing, that values do not appear in stdout, stderr, or argv, and that a shell-set `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, or `WEBHOOK_SIGNING_SECRET` is refused by the guard before spawn. Offboard tests still pass.

`npm test`: 861 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

### Also recorded

Docs PR #114 squash-merged 2026-12-01 as `2eb185e22508594cc707d7b05ac1ea8fd49db000`. Dependabot #111 (`@vercel/functions` 3.11.4) squash-merged 2026-12-01 as `b7b00b3630ee790d1fc92ff7e8a7cce1af00ea40`.

## Deploy 1: installed-detection no-op re-run

**Date:** 2026-12-02

**Goal:** Re-running `onboard:customer` (and `turso:customer`, `vercel:customer`, `bootstrap-org`, `provision:customer`) against an already-installed customer is a reported no-op.

**PR:** https://github.com/pesl98/new_p2p_indirect/pull/117 (#117).

**Merge SHA:** (not merged)

**Status:** done. Waiting on Architect and Peter review.

### What changed

- A second run reads names only: `turso group list` and `turso db show`, `vercel env ls` (names, not values), the schema table list in `sqlite_master`, and whether a user already exists. Each thing that is already present prints `already installed: …` and is not created again.
- `turso:customer --apply` does not call `turso db tokens create` when the shell already holds this database's token. `--rotate` is the only way that command mints a replacement token. `SESSION_SECRET` already in the shell is still reused.
- `vercel:customer --apply` still leaves an existing env name untouched unless `--rotate` (that remains the only path that passes `--force`). When every name is already set and the project is already linked, it does not redeploy. #103 shell guard and `redactSecrets` are unchanged.
- `provision:customer` and `bootstrap-org` skip schema apply when the expected tables are already present, and skip the org skeleton when the five cost centers and their fiscal-year budgets are already present. An existing admin user is skipped with exit 0. `bootstrap-admin` itself still exits 2 if any user exists, so it will not add a second admin.
- `db:migrate --seed` does not run the seed when the database already has users or org data. `onboard:customer` and `provision:customer` still refuse `--seed`.
- The orchestrator prints a summary of `done`, `skipped (already installed)`, `skipped (not requested)`, or `failed`, and exits 0 when nothing failed. Dry-run prints the same detection and does not write.
- No new required environment variable. `vercel.json` was not changed (no cron, no `regions`).

### Existing deploys

No production database, Vercel env, or Turso database is touched by this change. The running app is unchanged. An existing customer stays as it is until an operator re-runs the install commands, which now skip work that is already done.

### Tests

`server/src/onboardCustomer.test.js` covers an all-installed re-run (exit 0, no write command spawned, schema and admin left as they were) and a partial re-run (only the missing preview database, the missing env name, schema, org, and admin run). `server/src/provision.test.js` covers `db:migrate --seed` refusing a database that already has a user. `server/src/provisionCustomer.test.js` covers a second provision exiting 0 without a second admin. `server/src/customerShellGuard.test.js` still refuses another customer's shell before any write.

`npm test`: 866 passing. Client production build succeeded. `npm audit --omit=dev --audit-level=high` (root and `client`) reported 0 vulnerabilities.

