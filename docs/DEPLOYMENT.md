# ProcureFlow customer deployment

> **Operators:** the procedure is **[DEPLOY_MANUAL.md](DEPLOY_MANUAL.md)** (one Vercel project and one Turso database per customer, including session auth, SSO, and the append-only audit trail). Product capabilities live in **[SYSTEM_MANUAL.md](SYSTEM_MANUAL.md)**. The shorter runbook is **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md)** — preferred: `npm run onboard:customer -- --slug <customer>` (dry-run) then `--apply --email … --password …`. Stepped: `npm run turso:customer -- --apply` → Vercel project → `npm run vercel:customer -- --apply` → `provision:customer -- --with-org` → smoke → first login. This file is the technical reference: isolation model, env table, Auth API, Vercel internals, rollback details.

ProcureFlow is installed **one database per customer**. Customer A and customer B never share a SQLite file or Turso database. There is **no** shared-row `org_id` multi-tenancy. Authentication is therefore **local to that database** — a login on tenant A cannot see users in tenant B.

Operator copy-paste also lives in [`scripts/provision-customer.md`](../scripts/provision-customer.md). Dual-mode (local `better-sqlite3` vs Turso HTTP on Vercel) is unchanged. Env keys (no secrets) are listed in [`.env.example`](../.env.example).

**Real customer sequence:** prefer `npm run onboard:customer -- --slug <customer> --apply --email … --password … --smoke` (Turso + ensure Vercel project/link + env + redeploy, wait until Production is Ready, then migrate + org skeleton + optional first admin + smoke; **never seeds**). Stepped: `npm run turso:customer -- --apply` → `npm run vercel:customer -- --apply` (project add + link if needed, then env, redeploy, and the same Ready wait) → `npm run provision:customer -- --with-org` (or `db:migrate` → `bootstrap-org` → `bootstrap-admin`) → `npm run smoke`. Demo wipe stays opt-in: `npm run seed`. GitHub auto-deploy is still a dashboard connection.

**Auth:** email + bcrypt password in `user_credentials`, httpOnly `pf_session` cookie. Every business API requires that session. Body `requester_id` / `approver_id` cannot name another persona. Optional **OIDC or SAML** on that same cookie is configured per customer (below). The header persona switcher is **demo-only** (`DEMO_PERSONA_SWITCHER=1`; default **off**) and re-logins with the seed password.

---

## Isolation model

```
Customer A  →  Turso DB A  (or SQLite file A)  →  Vercel project A  →  TURSO_* for A
Customer B  →  Turso DB B  (or SQLite file B)  →  Vercel project B  →  TURSO_* for B
```

The application code and schema are identical. Isolation is the **connection string** (or `PROCUREMENT_DB_PATH`), not a tenant column. Pointing two projects at the same Turso URL **merges** those customers — do not do that.

| Mode | When | Connection |
| --- | --- | --- |
| Local SQLite | `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` both **omitted** | `better-sqlite3` file (`PROCUREMENT_DB_PATH` or `server/data/procurement.db`) |
| Turso HTTP | **both** URL and token set | `POST /v2/pipeline` (no native libsql `.so`) |
| Vercel | `VERCEL` / `VERCEL_ENV` | Turso **required**. Missing pair → HTML/JSON 503, not a local file |

Exactly one of the **selected** pair is fail-closed everywhere, including the server (`loadDbConfig` / `createApp` / `openDatabase`) and `db:migrate` / `db:status` / `bootstrap-org`. The error names the missing variable and does not print the value. Production and local select `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`. `VERCEL_ENV=preview` selects `TURSO_PREVIEW_DATABASE_URL` + `TURSO_PREVIEW_AUTH_TOKEN`. Both unset still uses local SQLite (and on Vercel, the existing “Turso is required” 503). Both set still uses Turso. A `file:` URL is not a tokenless database; local SQLite is only “both omitted”. Preview with both preview variables unset still refuses with `preview_db_unconfigured` and does not open production or SQLite.

---

## 1. Create an empty database for customer X

### Turso (typical customer / Vercel)

Classic libSQL database (not `--tursodb`). Token must be a **database token**, not an org/platform JWT. Prefer the one-command orchestrator (`npm run onboard:customer -- --slug acme`, dry-run first). The Turso-only CLI still works (dry-run first; `--apply` creates or **reuses**, never destroys):

```bash
curl -sSfL https://get.tur.so/install.sh | bash
turso auth login

# Customer A — preferred one-command (creates/links the Vercel project if needed):
# npm run onboard:customer -- --slug acme --apply --email … --password …

# Customer A — Turso step only
npm run turso:customer -- --slug acme            # dry-run (no Turso mutation)
npm run turso:customer -- --slug acme --apply    # create/reuse + print exports

# Customer B (separate database — do not reuse Acme’s URL or token)
npm run turso:customer -- --slug beta --apply
```

`--apply` reads `turso group list`, then creates or reuses group `procureflow-<slug>` and databases `procureflow-<slug>` and `procureflow-<slug>-preview` with `--group procureflow-<slug>` (no `--tursodb`, never the default group for a new database). It then runs `turso db show … --url` and `turso db tokens create` for the production database, plus a new `SESSION_SECRET` unless one is already exported. `--location` is passed only to `turso group create` when you set it. A known group quota that one new group would exceed stops the command. Preview env names are printed and are not written to Vercel. Copy the printed `export` lines into the shell, including `PROCUREFLOW_SECRET_SLUG` (the slug, not a secret). A shell that still holds another customer’s Turso host or an unlabeled secret is refused before Turso or Vercel starts. `--json` redacts the token to last 4 characters; full exports stay on human stdout.

### Local SQLite (laptop, air-gapped, or a file-per-customer VM)

```bash
# Customer A
export PROCUREMENT_DB_PATH="$PWD/server/data/acme.db"
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN

# Customer B
export PROCUREMENT_DB_PATH="$PWD/server/data/beta.db"
```

Do not commit `*.db` files (`server/data/` is gitignored).

---

## 2. Set connection env

**Turso**

```bash
# Prefer the lines printed by npm run turso:customer -- --slug <customer> --apply
export TURSO_DATABASE_URL='libsql://…'   # from `turso db show … --url`
export TURSO_AUTH_TOKEN='…'              # from `turso db tokens create …`
export SESSION_SECRET='…'                # minted unless already set in this shell
export PROCUREFLOW_SECRET_SLUG='<customer>'  # shell label, not a Vercel variable
```

**SQLite** — omit both Turso variables; optionally set `PROCUREMENT_DB_PATH`.

On Vercel, `npm run vercel:customer -- --slug <customer> --apply` (dry-run first) writes separate secrets for Production and Preview. Production gets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from the production database. Preview gets `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN` from `procureflow-<slug>-preview`. Each environment gets its own `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` (each at least 32 characters). The portal, cron, and webhook secrets are minted and are not copied from the shell. `PROCUREFLOW_TENANT` is the slug on both and is not sensitive. Secret rows use `vercel env add --sensitive`. The table is [CUSTOMER-DEPLOY-PLAN.md §3.1](CUSTOMER-DEPLOY-PLAN.md#31-per-environment-secrets). `PROCUREFLOW_SECRET_SLUG` must equal that slug when the shell already has a token or a generated secret (`SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`). A Turso host for a different customer, including `TURSO_PREVIEW_*` when set, exits before any Turso or Vercel process. The error names the variable and the slug and does not print the value. An existing Vercel key is left untouched unless you pass `--rotate` (`vercel env add` gets `--force` only then). Env changes do not apply to an already-built Preview — Redeploy. The command does not add a cron and does not set `WEBHOOK_TARGET_URL` or `SOURCING_ENABLED`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `SESSION_SECRET` | **Yes in customer / Vercel deploys** | HMAC key for the `pf_session` httpOnly cookie. At least 32 characters. `turso:customer`, `onboard:customer`, and `vercel:customer` refuse a shorter value already set in the shell (the value is not printed). Generate with `openssl rand -hex 32`, or unset it so `turso:customer --apply` mints a 32-byte hex secret. Production, Preview, and `vercel dev` refuse to boot when it is missing, shorter than 32 characters, or the development default. |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Vercel; optional locally | Tenant database. Auth rows live here. |
| `PROCUREMENT_DB_PATH` | No | Override local SQLite path. |
| `DEMO_PERSONA_SWITCHER` | No | Set to `1` to show the header persona switcher (demo only). Default **off** — customer deploys use login. |
| `BCRYPT_ROUNDS` | No | bcrypt cost (default 10). |
| `BOOTSTRAP_TOKEN` | No | Optional gate for `POST /api/auth/bootstrap`. Unset disables that route (`403 bootstrap_disabled`) and is not required at boot. At least 32 characters; shorter is ignored and warned at startup (the value is never logged). Send it as `X-Bootstrap-Token`. The CLIs do not set it. `npm run bootstrap-admin` does not read it. |
| `BASE_URL` | Smoke only | Origin for `npm run smoke` (`http://127.0.0.1:5000` or the customer Vercel URL). |
| `SMOKE_EMAIL` / `SMOKE_PASSWORD` | Smoke only | Optional login check after bootstrap. |
| `IDENTITY_PROVIDER` | No | `local` (default), `oidc`, or `saml`. See [§2.1](#21-sso-oidc-or-saml-per-customer). |
| `APP_BASE_URL` | When SSO is on | This customer’s public origin. Post-login redirect is `{origin}/`. |
| `LOCAL_LOGIN` | No | Default on. `0` disables password login for this deployment. |
| `WEBHOOK_TARGET_URL` | When webhooks are on | HTTPS endpoint for this customer’s ERP/AP. Not stored in the database. See [§2.2](#22-integrations-api-keys-and-webhooks-per-customer). |
| `WEBHOOK_SIGNING_SECRET` | When webhooks are on | HMAC key for `X-ProcureFlow-Signature`. Never committed, never returned by the API. |
| `CURRENCY` | No | `EUR` (default) or `USD`. Display locale is `nl-NL` (`€ 1.295,00`, non-breaking space after the symbol). Invalid values refuse to boot. Stored amounts stay integer cents; this is not FX. |
| `INVOICE_OCR_PROVIDER` | When PDF upload is on | `gateway`, or leave unset. Unset disables upload (fail closed). |
| `INVOICE_OCR_MODEL` | With the gateway provider | AI Gateway model id, for example a current Gemini flash model that accepts PDFs. |
| `AI_GATEWAY_API_KEY` | Off Vercel | Gateway credential. On Vercel, OIDC is enough. Never commit it. |
| `INVOICE_PDF_MAX_BYTES` | No | Optional cap at or below 4194304 (4 MiB). Invalid values use 4 MiB. |
| `INVOICE_OCR_TIMEOUT_MS` | No | OCR attempt timeout. Default 20000. Clamped to 24500. One retry after 1s. |
| `INVOICE_PROPOSAL_UPLOADS_PER_MINUTE` | No | Signed-in PDF uploads per user. Default 10. Integer 1–600. |
| `INVOICE_PROPOSAL_SOD` | No | `enforce` (default) or `off`. `enforce` blocks the uploader and the API-key creator. `off` is for a single-person tenant. |
| `SOURCING_ENABLED` | No | Buyer RFQ drafts. `1`, `true`, or `yes` turns the module on. Unset or any other value leaves it off: sourcing routes return **503** `sourcing_disabled` and the nav item stays hidden. Set on Production only until a customer runs a live RFQ. Not written by the CLIs. |
| `SOURCING_PDF_MAX_BYTES` | No | Optional cap for RFQ PDFs, at or below 4194304 (4 MiB). Invalid values use 4 MiB. |

### 2.1 SSO (OIDC or SAML) per customer

Set these only on the deployment that serves that customer. A second customer gets a second project and a second set of values. IdP endpoints and secrets stay in the environment. `tenant_settings` in that customer’s database stores only the provisioning switch and default role (default **off** / **`requester`**).

If `IDENTITY_PROVIDER` is `oidc` or `saml` and a required value is missing or invalid, SSO routes return **503** `sso_not_configured` and do not set `pf_session`. Password login continues unless `LOCAL_LOGIN=0`.

**OIDC**

| Variable | Required | Notes |
| --- | --- | --- |
| `OIDC_ISSUER` | Yes | HTTPS. `OIDC_ALLOW_INSECURE=1` allows `http` for a local mock IdP only. |
| `OIDC_CLIENT_ID` | Yes | |
| `OIDC_CLIENT_SECRET` | Yes | Confidential client. |
| `OIDC_REDIRECT_URI` | No | Default `{APP_BASE_URL}/api/auth/oidc/callback`. Register it on the IdP. |
| `OIDC_SCOPES` | No | Default `openid email profile`. Must include `openid`. |

The server uses authorization code + PKCE S256 + `state` + `nonce`, and verifies the ID token signature, issuer, audience, and expiry.

**SAML**

| Variable | Required | Notes |
| --- | --- | --- |
| `SAML_ENTRY_POINT` | Yes | HTTPS IdP SSO URL. `SAML_ALLOW_INSECURE=1` allows `http` for tests. |
| `SAML_IDP_CERT` | Yes | PEM, escaped newlines, or bare base64. |
| `SAML_IDP_ISSUER` | Yes | Assertion issuer must match. |
| `SAML_SP_ENTITY_ID` | Yes | Also the default audience. |
| `SAML_ACS_URL` | No | Default `{APP_BASE_URL}/api/auth/saml/acs`. |
| `SAML_AUDIENCE` | No | Defaults to the SP entity id. |
| `SAML_WANT_ASSERTIONS_SIGNED` | No | Default `true`. |
| `SAML_WANT_RESPONSE_SIGNED` | No | Default `false`. Both `false` is rejected. |

SP-initiated only. Point the IdP at `GET /api/auth/saml/metadata`. The ACS checks signature, audience, recipient, `NotOnOrAfter`, and replay.

**Who can sign in**

Existing users match a stored IdP subject (`user_identities`) or a verified email. OIDC requires `email_verified`. Unknown users are rejected unless `SSO_PROVISIONING=1` or an admin calls `PUT /api/auth/sso-settings` with `{ "provisioning": true, "defaultRole": "requester" }`. `sso_provisioning` and `sso_default_role` are aliases for those body fields. A bad role or flag is rejected and does not change the row. The role is never taken from the IdP. `SSO_DEFAULT_ROLE` must be `requester`, `approver`, `procurement`, `finance`, or `admin` if set. `vercel:customer` does not set these keys; add them in the Vercel project for that customer (Production and Preview) and redeploy.

### 2.2 Integrations (API keys and webhooks) per customer

API keys live in **this** customer’s database. Webhook delivery settings live in **this** deployment’s environment. `vercel:customer` mints `WEBHOOK_SIGNING_SECRET` separately on Production and Preview. `onboard:customer` and `vercel:customer` do not set `WEBHOOK_TARGET_URL`. Do not put either value in git.

| Variable | Required | Notes |
| --- | --- | --- |
| `WEBHOOK_TARGET_URL` | To deliver webhooks | `https` URL of the ERP/AP receiver. `http` is accepted only for `localhost` / `127.0.0.1`. |
| `WEBHOOK_SIGNING_SECRET` | To deliver webhooks | HMAC-SHA256 key. `vercel:customer --apply` mints a 32-byte hex string per environment and does not copy a shell value. Delivery also needs `WEBHOOK_TARGET_URL`. |

Apply the tables with the usual migrate (no extra SQL file):

```bash
npm run db:migrate
```

That creates `api_keys`, `api_key_rate_windows`, `integration_entity_links`, `integration_invoice_links`, `integration_idempotency`, and `webhook_outbox` (`CREATE TABLE IF NOT EXISTS`). The next process start does the same. Invoice external ids are `integration_invoice_links`. `integration_entity_links` is not rebuilt.

Operator steps, after the first admin can sign in:

1. Open **Administration → Integrations** (admin session only).
2. Create a key: name (this is the audit actor), scopes (`vendors:write`, `catalog:write`, `export:read`, `invoices:write`), optional expiry, requests per minute (default 60).
3. Copy the `pfk_…` value once into the password manager. The API list never returns it. The database stores SHA-256 only.
4. The ERP calls `POST /api/integrations/vendors`, `POST /api/integrations/catalog`, `POST /api/integrations/invoices`, and `GET /api/integrations/exports/invoices` or `…/payment-runs` with `Authorization: Bearer pfk_…`. A `pf_session` cookie is not a substitute. The key does not call the rest of `/api`.
5. Set the two webhook variables on Production and Preview, then redeploy. `GET /api/integrations/config` (admin cookie) reports whether each is set and the target host. It does not return the URL or the secret.
6. When a delivery is dead, use **Replay** on that screen (or `POST /api/integrations/outbox/:id/replay`). **Deliver pending** runs the outbox now.

Signature and retry behavior: [SYSTEM_MANUAL.md §5.14](SYSTEM_MANUAL.md#514-integrations) and [DEPLOY_MANUAL.md §8.8](DEPLOY_MANUAL.md#88-integrations).

---

## 3. Apply schema (`applySchema`) — no demo data

From the repo root (Node 18+, `npm install`):

```bash
npm run db:migrate
npm run db:status
```

`db:migrate` connects with the env above, runs `schema.sql` plus the existing migrations in `server/src/db.js` (`CREATE TABLE IF NOT EXISTS` + `ALTER` / rebuilds, including `users.status` and `user_credentials`). The same run creates `compliance_audit_events` and the append-only triggers on `audit_logs`, `sso_login_events`, `sso_assertion_uses`, and that ledger (`CREATE TRIGGER IF NOT EXISTS`). It also creates the Sprint 4 integration tables: `api_keys`, `api_key_rate_windows`, `integration_entity_links`, `integration_idempotency`, and `webhook_outbox`, plus `integration_invoice_links` for supplier-invoice external ids. That last table is created in place. `integration_entity_links` is not rebuilt. An existing customer database gets them on the next `db:migrate` or process start. No separate SQL file. It does **not** load cost centers or Alice/Bob/Carol sample PRs unless you pass `--seed`.

Empty schema still has **0 departments**. PR submit fails closed until cost centers + a FY 2026 budget exist — that is `npm run bootstrap-org` (next), not migrate.

`db:status` prints mode (`sqlite` / `turso-http`), table count vs expected, and user count. It does **not** apply schema, so you can tell an empty file from a migrated one. It never prints `TURSO_AUTH_TOKEN`.

Machine-readable:

```bash
npm run db:migrate -- --json
npm run db:status -- --json
npm run db:migrate -- --turso          # fail if TURSO_* are unset
```

First process start (`npm start` / Vercel cold start) also calls `applySchema` on an empty DB. Prefer `db:migrate` so you see health before traffic.

---

## 4. First admin bootstrap (empty tenant)

After `db:migrate`, the customer DB has **0 users** and, unless you ran `bootstrap-org`, **0 departments**. Until a user exists, `GET /api/auth/config` returns `{ bootstrapNeeded: true }`. The login screen explains that HTTP bootstrap is off unless a setup token is configured. `npm run provision:customer` is migrate plus optional `--with-org` plus this step when `--email` and `--password` are passed; it still **does not seed**. The primary path is the CLI below. It does not need `BOOTSTRAP_TOKEN`.

### Option A — CLI (same database the server uses)

```bash
# Local SQLite (default server/data/procurement.db, or PROCUREMENT_DB_PATH)
npm run bootstrap-admin -- \
  --name "Ada Admin" \
  --email ada@customer.com \
  --password 'choose-a-long-password'

# Turso tenant: same TURSO_* the app uses
export TURSO_DATABASE_URL=libsql://…
export TURSO_AUTH_TOKEN=…
npm run bootstrap-admin -- --email ada@customer.com --password '…'
# equivalent: node server/src/bootstrapAdmin.js --email ada@customer.com --password '…'
```

The CLI **refuses** if any users already exist (exit 2). After that, sign in as that admin and use **Administration → Users** to create more people.

One-shot empty tenant (still no demo data; this calls the same CLI):

```bash
npm run provision:customer -- --with-org \
  --email ada@customer.com \
  --password 'choose-a-long-password'
```

Omit `--with-org` if you only want schema + first admin.

### Option B — HTTP (optional)

Leave `BOOTSTRAP_TOKEN` unset on a normal customer. The route then returns **403** `bootstrap_disabled` and writes nothing. It is not required for the process to boot, and `/api/health` does not read it. A deployment that already has users keeps answering **409** whether or not the variable is set.

To use the route on an empty database, set `BOOTSTRAP_TOKEN` to at least 32 characters (shorter values are ignored, with a startup warning that does not print the value) and send the same value in `X-Bootstrap-Token`. A missing or wrong token is **403** `bootstrap_token_invalid` and is covered by the login rate limiter (rows in `login_rate_windows`, shared across instances; see the system manual). The comparison is SHA-256 digests with `timingSafeEqual`. The token is never logged. A successful call still hashes the password, writes `users` + `user_credentials`, sets the httpOnly session cookie, and appends `BOOTSTRAP_ADMIN` attributed to the new user. The login screen has a setup-token field for this path.

---

## 5. Org skeleton vs empty schema vs demo seed

Three tiers — do not confuse the skeleton with seed:

| Goal | Command | Result |
| --- | --- | --- |
| Empty schema | `npm run db:migrate` | Tables exist. `departments` / `budgets` empty. PR submit fails closed. |
| Org skeleton | `npm run bootstrap-org` or `provision:customer -- --with-org` | Five cost centers (MKT / ITE / FAC / HRP / ADM) + FY **2026** budgets at `10000000` cents. **Idempotent** (skip existing codes; do not overwrite live totals unless `--force-budget`). No users, catalog, or PRs. |
| Real customer login | then `bootstrap-admin` (or `provision:customer -- --email …`) then `smoke` | First admin only. Catalog, PRs, invoices stay blank. |
| Demo / training | `npm run seed` or `npm run db:migrate -- --seed` | **Destructive:** drops all app tables, reapplies schema, loads persona demo data + demo password |

```bash
# Same TURSO_* / PROCUREMENT_DB_PATH as migrate
npm run bootstrap-org
npm run bootstrap-org -- --json
# optional: --fiscal-year 2026 --budget-cents 10000000 --force-budget --turso
```

`bootstrap-org` applies schema first (same as `db:migrate`), then inserts missing department **codes**. It never sets `approver_user_id` — map heads in **Administration → Department Approvers** after users exist. There is **no create-department UI**; this CLI is the operator path.

```bash
# Demo only — wipes the database this env points at
npm run seed
```

Seed is the existing `server/src/seed.js` path. Do **not** run `npm run seed` against a production customer unless you intend to replace their data with the fictional walkthrough (Alice/Bob/… and the README demo password `ProcureFlow!demo`).

**Empty-customer UI:** the login page is the default. With 0 users it explains that the first admin is created with `npm run bootstrap-admin`, and it offers a setup-token field for the optional HTTP path. It does not create an account when `BOOTSTRAP_TOKEN` is unset. `GET /api/auth/config` reports `bootstrapNeeded: true`. `GET /api/users` without a session is 401. Leave `DEMO_PERSONA_SWITCHER` unset on a live tenant.

---

## 6. Vercel: one project (or clone) per customer

Same git repo, **separate Vercel projects**, each with its own Turso pair. Never paste customer A’s `TURSO_DATABASE_URL` into customer B.

### Per-customer checklist

- [ ] **New Vercel project** `procureflow-<customer>` (one project per customer). `vercel:customer --apply` / `onboard:customer --apply` run `vercel project add` (idempotent if it already exists) then `vercel link --yes --project`. Root directory = repo root when you deploy from this checkout. Build command is already `npm run build` in [`vercel.json`](../vercel.json). If this directory is linked to a different project, the command **stops** and does not retarget.
- [ ] **Dedicated Turso group and databases** via `npm run onboard:customer -- --slug <customer> --apply` (or `npm run turso:customer -- --slug <customer> --apply` — classic libSQL `turso group create procureflow-<customer>` and `turso db create procureflow-<customer> --group procureflow-<customer>`, plus `procureflow-<customer>-preview`, no `--tursodb`). Do **not** reuse another customer’s URL or token.
- [ ] From the laptop, with `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, and `PROCUREFLOW_SECRET_SLUG` already exported from `turso:customer` (the Vercel script **refuses to invent secrets**, and it does not overwrite a key that is already set unless you pass `--rotate`):

  ```bash
  vercel login                                          # once; vercel switch if you have multiple teams
  npm run vercel:customer -- --slug <customer>          # dry-run (no network): project add + link + env
  npm run vercel:customer -- --slug <customer> --apply  # ensure + link, then Production + Preview env + redeploy
  ```

  `--apply` sets/updates:

  | Variable | Value |
  | --- | --- |
  | `TURSO_DATABASE_URL` | This customer’s `turso db show … --url` |
  | `TURSO_AUTH_TOKEN` | This customer’s database token |
  | `SESSION_SECRET` | Long random string (signs the httpOnly session cookie) |

  on **Production and Preview**. It never sets `DEMO_PERSONA_SWITCHER`. `--project <name>` overrides the default `procureflow-<slug>`. Already linked to that name: create/link is skipped. Linked to a different project: fail closed.

  `vercel project add` does **not** connect GitHub. Production is `vercel deploy --prod` / `vercel redeploy` from this laptop. Git-push deploys still need a one-time Vercel↔GitHub connection in the dashboard. These commands do not pass `--scope` / `--team` (they use the CLI’s current team). Dashboard fallback if `project add` cannot run: create the project under the same team, then re-run. Do not share the project with another customer.

- [ ] Leave `DEMO_PERSONA_SWITCHER` unset (login, not the demo header switcher).
- [ ] `--apply` **redeploys** Production so env takes effect (`vercel redeploy` of the latest production deployment, or `vercel deploy --prod --yes` if none exists), then polls `vercel inspect <deployment> --json` until `readyState` is READY (default 4 minutes, `VERCEL_READY_TIMEOUT_MS`). Timeout, ERROR, or CANCELED exits non-zero. Env changes do not apply to an already-built Preview.
- [ ] From a laptop with the same `TURSO_*`: `npm run db:migrate` then `npm run bootstrap-org` then `npm run bootstrap-admin` (or `npm run provision:customer -- --with-org --email … --password …`). Do **not** `npm run seed`.
- [ ] Smoke the hostname. Preferred: pass `--smoke` on `onboard:customer --apply` (that command already waited for Ready). Stepped: `BASE_URL=https://<customer-project>.vercel.app npm run smoke` after `vercel:customer --apply` returns.

Dashboard fallback: Settings → Environment Variables → Production and Preview (or All Environments) → Redeploy. Prefer the CLI so operators do not hunt the dashboard for every customer.

Deploy itself: Vercel runs `npm run build` (Vite → `public/`), deploys [`api/index.js`](../api/index.js) for `/api` and [`api/invoice-proposal-upload.js`](../api/invoice-proposal-upload.js) for PDF uploads (`maxDuration` 60). `includeFiles` keeps `schema.sql` on both. Other `/api/*` requests rewrite to `api/index.js`. `public/` is served on the CDN. There is **no cron**.

Repeat as a **second project** for customer B. `npm run turso:customer -- --slug <b> --apply`, then `npm run vercel:customer -- --slug <b> --apply` (creates/links `procureflow-<b>` if this clone is not already linked to it). A checkout linked to customer A will **not** be silently retargeted to B. Leaving A’s URL in place would serve customer A’s data as customer B.

Entrypoints (unchanged):

| File | Role |
| --- | --- |
| [`api/index.js`](../api/index.js) | Vercel Node Function — default-exports Express |
| [`server/src/app.js`](../server/src/app.js) | Express factory (API + lazy DB init). Does not `listen`. |
| [`server/src/index.js`](../server/src/index.js) | Local listen on `PORT` (default 5000) |

---

## 7. Smoke (`npm run smoke`)

After migrate (and usually bootstrap), verify the running app — laptop or Vercel. The script checks `/api/health`, `/api/auth/config`, `/api/users`, unauthenticated `/api/auth/me` (401), plus departments/catalog. Exit 1 on failure.

```bash
# Laptop (app must be listening)
npm start
npm run smoke
# or: BASE_URL=http://127.0.0.1:5000 npm run smoke

# After bootstrap, optional login check:
npm run smoke -- --email ada@customer.com --password 'choose-a-long-password'

# Vercel customer hostname
BASE_URL=https://<customer-project>.vercel.app npm run smoke
```

Empty customer: `bootstrapNeeded: true` and `/api/users` → `[]`. After bootstrap or seed: `bootstrapNeeded: false`. Machine-readable: `npm run smoke -- --json`.

Missing Turso on Vercel is **503** with a setup page (HTML) or JSON `{ "error": "TursoConfigError" }` for `/api/*`. Smoke prints a Production+Preview / Redeploy hint in that case.

A 401 from Turso usually means an **org JWT** was pasted instead of `turso db tokens create`.

Operator troubleshooting (login with users but no passwords, Preview-only env, missing `SESSION_SECRET`): **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md#troubleshooting)**. Deprovision: **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md#rollback--wipe--deprovision)** (`npm run offboard:customer`).

---

## 8. Auth API

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/auth/config` | `{ auth, demoPersonaSwitcher, bootstrapNeeded }` — public |
| `POST` | `/api/auth/login` | `{ email, password }` → httpOnly `pf_session` cookie |
| `POST` | `/api/auth/logout` | Clears the cookie |
| `GET` | `/api/auth/me` | Session user or 401 |
| `POST` | `/api/auth/bootstrap` | Optional first admin (empty `users` table). Public, fail-closed: `403 bootstrap_disabled` without `BOOTSTRAP_TOKEN` (≥ 32 characters); `403 bootstrap_token_invalid` without a matching `X-Bootstrap-Token`; **409** once any user exists. `npm run bootstrap-admin` is the path that needs no token. |

Cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `VERCEL` or `NODE_ENV=production`. TTL 7 days. The signed payload includes `sv` (`users.session_version`, default 1). Each authenticated request compares it with the user row. A mismatch or an inactive user is **401** and the cookie is cleared. Password change, admin password reset, deactivation, and role change increment the version. `POST /api/auth/password` (`current_password`, `new_password`) does that for the signed-in user and returns a fresh cookie. An inactive password login is **401** `Invalid email or password`, the same body as a wrong password. OIDC and SAML refuse an inactive user and set no cookie.

Passwords are bcrypt hashes in `user_credentials`. They are never returned on `GET /api/users` or `/api/auth/me`.

### Admin user management

Signed-in **admin** (`req.user.role === 'admin'`):

| Method | Path |
| --- | --- |
| `GET` | `/api/users` (optional `?status=active\|inactive\|all`) — any signed-in user; 401 without a session |
| `POST` | `/api/users` — create (name, unique email, role, department_id, title, approval_limit cents, optional password) |
| `PATCH` | `/api/users/:id` — edit core fields |
| `PATCH` | `/api/users/:id/status` — `active` / `inactive` (soft-deactivate) |
| `POST` | `/api/users/:id/password` — set / reset password |
| `DELETE` | `/api/users/:id` — **405** (deactivate instead) |

Mutating user routes require the session cookie and an admin role. The same session is required on the rest of the P2P API. A body persona id that does not match `req.user` is rejected.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [SPRINT-LOG.md](SPRINT-LOG.md). Smoke without a cookie expects 401 on `/api/users`, `/api/departments`, and `/api/catalog`. After `--email` / `--password`, those GETs run again with the session.

---

## 9. Secrets checklist

Store these in Vercel env / a password manager. **Never commit** `.env`, tokens, or `*.db`.

| Secret | Required | Notes |
| --- | --- | --- |
| `TURSO_AUTH_TOKEN` | Turso / Vercel | Database token only. Rotate with `turso db tokens create` and Redeploy. |
| `TURSO_DATABASE_URL` | Turso / Vercel | Identifies the customer DB. Not a password, still treat as sensitive. |
| `SESSION_SECRET` | Customer / Vercel | Signs the httpOnly session cookie. Generate a long random string. Rotate by changing the env and Redeploy (existing sessions invalidate). |
| `PROCUREMENT_DB_PATH` | SQLite only | Filesystem path; protect the file (contains all P2P data). |
| `OIDC_CLIENT_SECRET` | When `IDENTITY_PROVIDER=oidc` | IdP client secret for this customer only. Not stored in the database. |
| `SAML_IDP_CERT` | When `IDENTITY_PROVIDER=saml` | IdP signing certificate. Not a private key. |
| `WEBHOOK_SIGNING_SECRET` | When webhooks are on | HMAC key for outbound webhooks. Not stored in the database. Not returned by the API. |
| `WEBHOOK_TARGET_URL` | When webhooks are on | Receiver URL. Treat as sensitive if it contains a token. The API returns the host only. |

Also confirm:

- [ ] Customer A and B have **different** Turso URLs (or different SQLite paths)
- [ ] Preview **and** Production env vars are set (`TURSO_*` and `SESSION_SECRET`) — `npm run vercel:customer -- --slug <customer> --apply`
- [ ] `.env` / `.env.local` are gitignored (already)
- [ ] Tokens are not in `vercel.json`, README, or screenshots
- [ ] Seed was skipped for a real customer (or accepted as a wipe)
- [ ] First admin was created via bootstrap (UI or `npm run bootstrap-admin`), not by sharing the demo password
- [ ] `BASE_URL=https://<this-customer>.vercel.app npm run smoke` passed after Redeploy

---

## 10. Rollback / wipe / re-seed

**Local SQLite**

```bash
# Wipe this customer file, then migrate to an empty schema again
rm -f "$PROCUREMENT_DB_PATH" "$PROCUREMENT_DB_PATH"-wal "$PROCUREMENT_DB_PATH"-shm
npm run db:migrate
```

**Turso data wipe (then recreate — not deprovision)**

```bash
# Destroy is irreversible. Recreate a new empty DB, then migrate.
# The Vercel project and its env stay. To take the customer down, use offboard:customer.
turso db destroy procureflow-acme --yes
npm run turso:customer -- --slug acme --apply   # recreate + new token + exports
# then: npm run vercel:customer -- --slug acme --apply
npm run db:migrate
```

**Re-seed (destructive demo)**

```bash
npm run seed
# or: npm run db:migrate -- --seed
```

This drops every application table on the **currently configured** database and reloads sample data. There is no in-app “undo”. Point env at the intended customer first.

**Vercel rollback**

- Instant Rollback to a previous deployment in the Vercel dashboard (code only; the Turso DB is not reverted).
- To roll back **data**, restore a Turso dump / recreate + migrate / re-seed. Pointing the project at a previous database URL is a data rollback if that DB still exists.
- To deprovision, prefer `npm run offboard:customer -- --slug <customer>` (dry-run), then `--apply --confirm-slug <customer>`. That removes the per-target list: Production `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, and `PROCUREFLOW_TENANT`; Preview `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, and the same five non-URL keys. A missing key is success. It then runs `turso db shell procureflow-<slug> .dump` into a file outside the git checkout (default `$HOME/tmp`, or `--dump-dir`) and does not print the dump. The file mode is `0600`. If the dump reports the database is already gone, that is success and destroy is not run. Any other non-zero exit, an empty file, or a spawn error does not run `turso db destroy`. A dump path inside the checkout is refused before any env change. `--apply` alone does not destroy. A checkout linked to a different Vercel project fails closed. The preview database is not destroyed. `turso db tokens invalidate` is not called (it is group-wide; databases already in the default group stay there). The Vercel project is left in place (`vercel project rm` on CLI 59.26.0 has no `--yes`). Details: **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md#rollback--wipe--deprovision)** and **[DEPLOY_MANUAL.md](DEPLOY_MANUAL.md#9-offboarding)**.

---

## Laptop demo

The existing main demo still works. Seed creates Alice/Bob/… with the README demo password `ProcureFlow!demo`.

```bash
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN
npm install
npm run seed          # local server/data/procurement.db
# optional: export DEMO_PERSONA_SWITCHER=1   # keep the header switcher
npm run dev           # API :5000 + Vite :3000
# or: npm start       # http://localhost:5000
npm test
```

Customer path: empty DB → `npm run db:migrate` → `npm run bootstrap-org` → `npm run bootstrap-admin` → `npm start` → `npm run smoke`. Leave `DEMO_PERSONA_SWITCHER` unset. Env template: [`.env.example`](../.env.example).

Capabilities + deploy overview: [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md). New-customer walkthrough: [CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md). See [README.md](../README.md) walkthroughs and [ARCHITECTURE.md](ARCHITECTURE.md) for the P2P control model.
