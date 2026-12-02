# Onboard a new ProcureFlow customer

This is the operator runbook. Follow it top to bottom for **one new customer**. You do not need to read the rest of the README.

Worked example: **Acme**. Replace `acme` / `Acme` / `admin@acme.test` with the real customer slug, display name, and first-admin email.

**Happy path (preferred):** one operator command. Dry-run first (no network); `--apply` chains Turso → ensure Vercel project + link → env + redeploy, waits until that Production deployment is Ready, then provisions. `--with-org` is **on by default** here. Secrets minted by Turso stay in-process — you do not copy `export` lines between commands. `--smoke` on the same `--apply` is the preferred close.

```bash
npm run onboard:customer -- --slug acme
npm run onboard:customer -- --slug acme --apply \
  --email admin@acme.test --password 'choose-a-long-password' \
  --name "Ada Admin" \
  --smoke
```

`--apply` creates or reuses the Vercel project `procureflow-acme` (`vercel project add`) and links this checkout (`vercel link --yes --project procureflow-acme`) before it pushes env. If this directory is already linked to that project, those commands are skipped. If it is linked to a **different** project, `--apply` stops and does not retarget it. After redeploy (or the first `vercel deploy --prod`), it polls `vercel inspect <deployment> --json` until `readyState` is READY (default 4 minutes, `VERCEL_READY_TIMEOUT_MS`) and only then returns, so `--smoke` is not racing a build.

`vercel project add` does not connect GitHub. Production is deployed from this laptop (`vercel deploy --prod` / `vercel redeploy`). Git-push deploys still need a one-time Vercel↔GitHub connection in the dashboard.

**Stepped path (explicit/advanced):** `npm run turso:customer -- --apply` → `npm run vercel:customer -- --apply` (ensure + link + env) → `provision:customer -- --with-org` → smoke → first login. Same sequence as the orchestrator; use it when you need to re-run one step.

**Re-run (already installed):** the same commands are safe to run again. Each step reads names only — `turso group list` and `turso db show`, `vercel env ls` (names, not values), the schema table list, and whether an admin user already exists — and prints `already installed: <thing>` instead of creating it again. A shell that already holds this customer's database token is reused. Nothing is minted or overwritten unless you pass `--rotate`. A database that already has users or org data is not seeded. The orchestrator ends with a summary (`done`, `skipped (already installed)`, or `failed`) and exits 0 when every requested step is already installed. Dry-run prints that same detection and does not write. `npm run bootstrap-admin` on a database that already has a user still exits 2; `onboard:customer` and `provision:customer` skip that call.

| Next | Where |
| --- | --- |
| **Deploy and operations manual** (procedure, SSO, audit, offboard) | **[DEPLOY_MANUAL.md](DEPLOY_MANUAL.md)** |
| **System manual** (what the app can do + deploy overview) | **[SYSTEM_MANUAL.md](SYSTEM_MANUAL.md)** |
| Technical reference (isolation, APIs, env table, rollback details) | [DEPLOYMENT.md](DEPLOYMENT.md) |
| Copy-paste operator checklist | [`scripts/provision-customer.md`](../scripts/provision-customer.md) |
| Env key names (no secrets) | [`.env.example`](../.env.example) |
| Control model / known product limits | [ARCHITECTURE.md](ARCHITECTURE.md) |

---

## What you are installing

ProcureFlow is **one database per customer**. Acme and Beta never share a Turso database, SQLite file, or Vercel project URL.

```
Acme  →  Turso DB procureflow-acme  →  Vercel project procureflow-acme  →  that project’s TURSO_* + SESSION_SECRET
Beta  →  Turso DB procureflow-beta  →  Vercel project procureflow-beta  →  a *different* URL and token
```

The application code is the same. Isolation is the **connection string**. Pasting Acme’s `TURSO_DATABASE_URL` into Beta’s Vercel project **merges** those customers. Do not do that.

Auth is **email + password local to that database** (httpOnly `pf_session` cookie), plus optional **OIDC or SAML** on the same cookie. The cookie carries `users.session_version`. A password change, admin reset, deactivation, or role change rejects cookies signed before that change. Configure the IdP on this customer’s Vercel project only ([DEPLOYMENT.md §2.1](DEPLOYMENT.md#21-sso-oidc-or-saml-per-customer)). Leave `IDENTITY_PROVIDER` unset to keep password login. The header persona switcher is demo-only — leave it off for a live tenant.

---

## Prerequisites

Do this once on the operator laptop before the first customer.

- [ ] **Node.js 18+** and **npm 9+** (`node -v`, `npm -v`)
- [ ] **GitHub access** to [`pesl98/new_p2p_indirect`](https://github.com/pesl98/new_p2p_indirect) (clone + the Vercel GitHub integration can import it)
- [ ] **Vercel account** that can create a new project from that repo
- [ ] **Turso account** (create at [turso.tech](https://turso.tech) if needed)
- [ ] **Turso CLI** — used by `npm run turso:customer -- --apply` (`turso auth login`)
- [ ] **Vercel CLI** (`npm i -g vercel`, then `vercel login`) — used to create/link the project and push env. If you belong to more than one team, `vercel switch` to the right one first (the CLI uses the current team; these commands do not pass `--scope`).
- [ ] A **password manager** for URL, database token, `SESSION_SECRET`, and the first-admin password. Never commit `.env`, tokens, or `*.db`.

```bash
# Turso CLI (macOS / Linux) — needed for npm run turso:customer -- --apply
curl -sSfL https://get.tur.so/install.sh | bash
turso --version

# Vercel CLI (needed for npm run vercel:customer -- --apply)
npm i -g vercel
vercel login
vercel --version

# Repo
git clone https://github.com/pesl98/new_p2p_indirect.git
cd new_p2p_indirect
npm install
npm install --prefix server
npm install --prefix client
```

Confirm Node is 18 or newer. The Vercel project should also run Node 18+ (Project → Settings → General → Node.js Version).

---

## 0. Preferred: one-command orchestrator

After Turso + Vercel CLIs are logged in (below), the usual operator entry is:

```bash
npm run onboard:customer -- --slug acme
npm run onboard:customer -- --slug acme --apply \
  --email admin@acme.test --password 'choose-a-long-password' \
  --name "Ada Admin" \
  --smoke
```

| Flag | Meaning |
| --- | --- |
| (default) | Dry-run. Prints the full Turso → ensure project + link → env → wait for Ready → provision plan. Exit 0. No network. Does not invent secrets. |
| `--apply` | Create/reuse the Turso DB, create/reuse the Vercel project and link this checkout, push env, wait until Production is Ready, migrate + org skeleton, optional first admin. |
| `--with-org` | Default **on** for this command (unlike `provision:customer`, which requires the flag). |
| `--no-org` | Skip cost centers / FY budgets. |
| `--smoke` | After provision, hit `https://procureflow-acme.vercel.app` (or `--base-url`). Safe on the same `--apply`: that command already waited for Production Ready. |
| `--db` / `--project` | Override Turso DB name or Vercel project name. |
| `--json` | Machine summary. Tokens redacted to last 4 characters. |

`--apply` never seeds, never invents Turso URL/token, never sets `DEMO_PERSONA_SWITCHER`, and never destroys a database.

**Deprovision** (later, not part of this happy path): `npm run offboard:customer -- --slug acme` (dry-run), then `--apply --confirm-slug acme`. See [Rollback / wipe / deprovision](#rollback--wipe--deprovision).

The rest of this document is the **same sequence, command by command**.

---

## 1. Turso account / login

```bash
turso auth login
turso auth whoami
```

Use a Turso org the operator is allowed to create databases in. You do **not** need a Turso org JWT in the app — that token is the wrong kind (see step 3).

---

## 2–4. Turso database + token + `SESSION_SECRET`

Create **one** classic libSQL database for this customer, mint a **database token**, and generate `SESSION_SECRET`. Prefer the operator CLI (dry-run first — it does not invent secrets or call Turso):

```bash
# See planned DB name + exact turso commands (no mutation)
npm run turso:customer -- --slug acme

# Create/reuse group procureflow-acme, both databases, mint a production token, print exports
npm run turso:customer -- --slug acme --apply
```

`--apply` requires the Turso CLI and `turso auth login`. It reads `turso group list` before it creates anything. It runs (and you can still run by hand):

```bash
turso group create procureflow-acme
turso db create procureflow-acme --group procureflow-acme
turso db create procureflow-acme-preview --group procureflow-acme
turso db show procureflow-acme --url
turso db tokens create procureflow-acme
```

Name pattern: group `procureflow-<customer-slug>`, production database `procureflow-<customer-slug>` (override with `--db <name>`; the preview name is then `<db>-preview`). Lowercase, no spaces. Do **not** pass `--tursodb` (that is a different engine; ProcureFlow talks HTTP `/v2/pipeline` to classic libSQL). New databases are created only in the customer group, never in the default group. `--location` is passed only to `turso group create`, and only when you set it. No region is hard-coded.

If `turso group list` (or `--max-groups` / `TURSO_MAX_GROUPS`) shows that one new group would exceed the quota, `--apply` exits non-zero and does not use the default group instead. `TURSO_MAX_GROUPS` is not a deployment variable.

If the group or either database already exists, `--apply` **reuses** it. It never destroys a database and never calls `turso db tokens invalidate`. Databases that already live in Turso’s default group stay there until a person recreates them in `procureflow-<slug>`. The command reports that and leaves them in place. Do not run `turso db tokens invalidate` on the default group: that invalidates every token in the group, including other customers that still share it.

The command prints the preview database name and the names `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN`. It does not write those to Vercel and does not mint a preview token. `vercel:customer --apply` does that later, from `procureflow-<slug>-preview`, and it does not copy the production URL or token onto Preview. When you override the production name, pass the same `--db` to `vercel:customer`. `onboard:customer` does that for you, and it forwards `--location` and `--max-groups`. `--db` is the Turso database the shell URL must name. It does not change the Vercel project.

Copy the printed `export TURSO_DATABASE_URL=…`, `export TURSO_AUTH_TOKEN=…`, `export SESSION_SECRET=…`, and `export PROCUREFLOW_SECRET_SLUG=acme` into this shell and a password manager. `--json` redacts the token to its last 4 characters; full export lines are still printed on human stdout after `--apply`. `PROCUREFLOW_SECRET_SLUG` is the slug, not a secret, and it is not written to Vercel.

`SESSION_SECRET` HMAC-signs the httpOnly `pf_session` cookie. `--apply` mints a new 32-byte hex secret **unless** `SESSION_SECRET` is already set in this environment — then it **reuses** it (does not silently rotate). A value already set must be at least 32 characters, and `PROCUREFLOW_SECRET_SLUG` must equal this slug. The same label is required for `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `TURSO_AUTH_TOKEN`, and `TURSO_PREVIEW_AUTH_TOKEN` when those are already exported. `turso:customer`, `onboard:customer`, and `vercel:customer` refuse a shorter `SESSION_SECRET`, and they refuse another customer’s Turso host (a `procureflow-beta…` URL with `--slug acme`, including `TURSO_PREVIEW_DATABASE_URL` when it is set). The error names the variable and the slug and does not print the value. Nothing is spawned. Generate a new secret **per customer** with `openssl rand -hex 32`, or unset it and let `--apply` mint one. Do not reuse Acme’s secret on Beta.

| Right | Wrong |
| --- | --- |
| `turso db tokens create procureflow-acme` | `turso auth token` / org / platform JWT |
| Token minted for **this** database | A token copied from another customer |

`TURSO_AUTH_TOKEN` must be the **database token**. An org JWT looks like it might work and then returns **401** from Turso (the app surfaces that as a 503 configuration error). If you are unsure which token you have, re-run `npm run turso:customer -- --slug acme --apply` (or `turso db tokens create`) and replace the env var.

Help: `npm run turso:customer -- --help`.

---

## 5. Ensure the Vercel project and link this checkout

Same git repo, **new project** — do not add this customer as a second domain on an existing ProcureFlow project. `onboard:customer --apply` and `vercel:customer --apply` do this before env (confirmed against Vercel CLI 59.24.0):

```bash
vercel project add procureflow-acme
vercel link --yes --project procureflow-acme
```

| Situation | What `--apply` does |
| --- | --- |
| No `.vercel/project.json` | `vercel project add` (create, or reuse if the CLI reports the project already exists / HTTP 409), then `vercel link --yes --project procureflow-acme` |
| Already linked to `procureflow-acme` | Skip both commands |
| Linked to a different project | Stop. Does not retarget, does not change env |

`vercel project add` only creates the project (the CLI lowercases the name). It does **not** import the GitHub repo or turn on git-push deploys. After env is set, `--apply` deploys from this laptop (`vercel redeploy`, or `vercel deploy --prod --yes` when there is no Production deployment yet).

**Remaining human step (GitHub):** if you want `git push` to deploy, connect Vercel to GitHub once at the account/team level and attach this repo on the project. That connection is not reliable from these commands, so this runbook does not claim a zero-click GitHub import. Laptop deploy does not need it.

Uses the Vercel CLI’s current team. If the project shows up under the wrong team, `vercel switch` and re-run; these commands do not pass `--scope` or `--team`.

Dashboard fallback (only if `project add` cannot run — permissions or scope): **Add New… → Project**, name `procureflow-acme`, root = repository root, then re-run. Do not attach Acme to another customer’s project. Confirm Node.js 18+ under Project → Settings → General if the first deploy fails on an older runtime (`project add` uses the account default and does not set Node).

What Vercel does on each deploy:

- Runs `npm run build` (Vite → `public/`)
- Deploys [`api/index.js`](../api/index.js) as one Node Function (`includeFiles` keeps `schema.sql`)
- Rewrites `/api/*` to that function
- Serves `public/` on the CDN

There is **no cron**.

---

## 6. Set environment variables (separate Production and Preview secrets)

Keep `PROCUREFLOW_SECRET_SLUG` equal to this slug when the shell already holds a token or a generated secret. Production may reuse the Turso URL, token, and `SESSION_SECRET` already exported by `turso:customer --apply`. Preview does not. The script mints a different preview `SESSION_SECRET` (at least 32 characters) and reads the preview database itself when those values are not already in the shell. It also mints `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` separately for Production and Preview (32-byte hex, at least 32 characters). Those three are never copied from the shell. Secret values are stored with `vercel env add --sensitive`. `PROCUREFLOW_TENANT` is the slug and is plain. The command does not add a cron and does not set `WEBHOOK_TARGET_URL` or `SOURCING_ENABLED`. The full table is [CUSTOMER-DEPLOY-PLAN.md §3.1](CUSTOMER-DEPLOY-PLAN.md#31-per-environment-secrets).

```bash
# See the per-environment checklist + exact commands (no Vercel or Turso network, no mutation)
npm run vercel:customer -- --slug acme

# Set missing names on Production and Preview, then redeploy
npm run vercel:customer -- --slug acme --apply

# Replace keys that are already set (vercel env add --force). Omit this on a first install.
npm run vercel:customer -- --slug acme --apply --rotate
```

`--slug acme` targets project `procureflow-acme` (override with `--project <name>`). `--apply` requires the Vercel CLI and `vercel login`. It ensures the project and link (step 5) before setting env. It lists existing names with `vercel env ls` and does not print that output or read values. A key that is already present is left untouched. `--rotate` is the only way `vercel env add` receives `--force`. Help: `npm run vercel:customer -- --help`.

| Variable | Value | Production | Preview | Sensitive |
| --- | --- | --- | --- | --- |
| `TURSO_DATABASE_URL` | Production database (`turso db show procureflow-acme --url`) | ✓ | | ✓ |
| `TURSO_AUTH_TOKEN` | Production database token (`turso db tokens create procureflow-acme`) | ✓ | | ✓ |
| `TURSO_PREVIEW_DATABASE_URL` | Preview database `procureflow-acme-preview` | | ✓ | ✓ |
| `TURSO_PREVIEW_AUTH_TOKEN` | Token for that preview database | | ✓ | ✓ |
| `SESSION_SECRET` | Minted independently per environment (at least 32 characters) | ✓ | ✓ (different value) | ✓ |
| `PORTAL_TOKEN_SECRET` | Minted independently per environment (32-byte hex, at least 32 characters). Not taken from the shell. | ✓ | ✓ (different value) | ✓ |
| `CRON_SECRET` | Minted independently per environment (32-byte hex, at least 32 characters). Not taken from the shell. No cron is added. | ✓ | ✓ (different value) | ✓ |
| `WEBHOOK_SIGNING_SECRET` | Minted independently per environment (32-byte hex, at least 32 characters). Not taken from the shell. `WEBHOOK_TARGET_URL` stays unset. | ✓ | ✓ (different value) | ✓ |
| `PROCUREFLOW_TENANT` | `acme` | ✓ | ✓ | |

Leave **unset** (the script will not add this):

| Variable | Why |
| --- | --- |
| `DEMO_PERSONA_SWITCHER` | Default is off. Set to `1` only for a training demo that should show the header persona switcher. Live customers use login. |

Do **not** set `PROCUREMENT_DB_PATH` on Vercel. Local SQLite is not available in serverless.

**Env changes do not apply to an already-built deployment** — `--apply` redeploys so they take effect.

Dashboard fallback (if you cannot use the CLI): Settings → Environment Variables → set the Production column and the Preview column from the table above. Mark the secret rows Sensitive. Set `PROCUREFLOW_TENANT` to the slug on both environments and leave it plain. Then Redeploy. Do not paste the production URL, token, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, or `WEBHOOK_SIGNING_SECRET` onto Preview.

---

## 7. Deploy / Redeploy after env change

`npm run vercel:customer -- --slug acme --apply` rebuilds the latest Production deployment (`vercel redeploy`). If there is no Production deployment yet, it falls back to `vercel deploy --prod --yes`. It then polls `vercel inspect <that-deployment> --json` until `readyState` is READY (keeps waiting only while Building, Queued, or Initializing). The default wait is 4 minutes (`VERCEL_READY_TIMEOUT_MS`). Timeout, ERROR, or CANCELED exits non-zero and tells you to inspect or redeploy from the Vercel dashboard. The command does not return — and `onboard:customer --smoke` does not start — until that deployment is Ready.

Production URL: `https://procureflow-acme.vercel.app` (or the project’s alias).

Opening the URL before this wait finishes often still shows the 503 Turso setup page. If you set env in the dashboard instead of the script, Redeploy there and wait until that deployment is Ready, then continue. GitHub auto-deploy is still a separate dashboard connection.

---

## 8. From the laptop: migrate, then bootstrap (do **not** seed)

Use the **same** `TURSO_*` you pasted into Vercel. Schema does **not** apply itself usefully for operators — first process start can call `applySchema`, but you want `db:migrate` so you see health before handing over the URL.

```bash
cd /path/to/new_p2p_indirect

export TURSO_DATABASE_URL='libsql://…'    # Acme URL from turso:customer --apply
export TURSO_AUTH_TOKEN='…'               # Acme *database* token from turso:customer --apply
export SESSION_SECRET='…'                 # production value only; Preview has its own

# Optional: fail closed if TURSO_* are missing
npm run db:migrate -- --turso
npm run db:status

# Cost centers + FY 2026 budgets (idempotent; never wipes). Skip only if you
# are proving login and do not need PR submit yet. See §11.
npm run bootstrap-org
```

`db:status` prints mode (`turso-http`), table count, and user count. It never prints `TURSO_AUTH_TOKEN`. On a fresh customer you should see **0 users**. `bootstrap-org` does not create users.

`db:migrate` also installs the audit ledger (`compliance_audit_events`) and the triggers that reject `UPDATE`/`DELETE` on `audit_logs`, `sso_login_events`, `sso_assertion_uses`, and that ledger. Re-running migrate on a database that already has them is safe (`IF NOT EXISTS`). You do not run a separate audit migration.

### First admin (pick one)

**A — CLI (preferred for operators)**

```bash
npm run bootstrap-admin -- \
  --name "Ada Admin" \
  --email admin@acme.test \
  --password 'choose-a-long-password'
```

**B — one-shot wrapper** (migrate + optional org skeleton + bootstrap; still **never seeds**)

```bash
npm run provision:customer -- --with-org \
  --name "Ada Admin" \
  --email admin@acme.test \
  --password 'choose-a-long-password'
```

Omit `--with-org` if you only want schema + first admin (departments stay empty until `npm run bootstrap-org`).

**C — HTTP (optional, off by default)** if the database still has 0 users **and** the server has `BOOTSTRAP_TOKEN` (at least 32 characters). Open the Production URL, use **Create the first admin**, and fill the setup-token field (`X-Bootstrap-Token`). Without that env the page explains the route is disabled and the POST returns `403 bootstrap_disabled` without creating a user. `onboard:customer` does not set the variable. Prefer A or B.

The CLI **refuses** (exit 2) if any users already exist. Additional people are created in the UI, not by running bootstrap again. A database that already has users makes `POST /api/auth/bootstrap` return **409** even when no token is configured.

### Do not seed a real customer

Three tiers — pick one; do not confuse the org skeleton with seed:

| Goal | Command | Result |
| --- | --- | --- |
| Empty schema | `npm run db:migrate` | Tables exist. `departments` / `budgets` are empty. PR submit fails closed. |
| Org skeleton | `npm run bootstrap-org` (or `provision:customer -- --with-org`) | Five cost centers + FY 2026 budgets. **Idempotent.** No users, no demo personas. |
| Demo / training wipe | `npm run seed` | **Destructive:** drops all app tables, loads Alice/Bob/… and password `ProcureFlow!demo` |

```bash
# DEMO ONLY — wipes whatever TURSO_* / SQLite this shell points at
# npm run seed
```

---

## 9. First admin login; create additional users

1. Open `https://<acme-project>.vercel.app`.
2. Sign in with the bootstrap email and password.
3. You should land in the app, not the demo persona switcher.
4. **Administration → Users** (admin role only):
   - Create requesters, approvers, procurement, finance, and extra admins.
   - Unique email, role, optional department, title, approval limit (major units in the form, dot decimal; stored as integer cents of the deployment currency, default EUR).
   - Set a password on create, or **Set password** later.
   - Soft-deactivate instead of delete (`DELETE` is 405).

Hand each person their own password. Do **not** share `ProcureFlow!demo` on a live tenant.

---

## 10. Smoke the hostname

From the same laptop (app does not need to be running locally — smoke is HTTP against `BASE_URL`):

```bash
export BASE_URL=https://<acme-project>.vercel.app
npm run smoke

# Optional login check (after bootstrap):
npm run smoke -- --email admin@acme.test --password 'choose-a-long-password'
```

Expect exit 0. The script hits `/api/health`, `/api/auth/config`, `/api/users`, unauthenticated `/api/auth/me` (must be **401**), plus departments/catalog.

- Empty tenant (migrate only): `bootstrapNeeded: true`, `/api/users` → `[]`.
- After bootstrap: `bootstrapNeeded: false`.

Machine-readable: `npm run smoke -- --json`.

---

## 11. Cost centers and department approvers (`bootstrap-org`)

`db:migrate` leaves `departments` and `budgets` empty. Until cost centers and a FY budget exist, PR submit fails closed (no department head / no budget). Fiscal year in budget joins is hardcoded **2026**.

There is **no in-app “create department” or “create budget” form**. The operator path is `npm run bootstrap-org` (or `provision:customer -- --with-org` in step 8). **Administration → Department Approvers** only assigns a step-1 head (`departments.approver_user_id`) on **existing** rows. Do **not** set heads in SQL — map them in the UI after users exist.

Default skeleton (idempotent; skip codes that already exist; never wipe or rename):

| Code | Name | FY 2026 `total_budget` |
| --- | --- | --- |
| MKT | Marketing | `10000000` cents (€ 100.000,00) |
| ITE | IT | same |
| FAC | Facilities | same |
| HRP | HR | same |
| ADM | Finance | same |

`committed_amount` / `actual_spent` start at 0. `approver_user_id` stays unset.

```bash
# Same TURSO_* (or PROCUREMENT_DB_PATH) as migrate / bootstrap-admin
npm run bootstrap-org
npm run bootstrap-org -- --json
# optional: --fiscal-year 2026 --budget-cents 10000000
# optional: --force-budget   # rewrite total_budget only; never touches committed/actual
```

Safe to re-run. Existing department names and live budget totals are left alone unless you pass `--force-budget` (totals only). This command **never** creates users, suppliers, catalog, or PRs. Never pass `--seed`.

If you already ran `provision:customer -- --with-org …` in step 8, you do not need to run `bootstrap-org` again.

Then:

1. Administration → Users — set each person’s department if you skipped it at create.
2. Administration → Department Approvers — pick a step-1 head per cost center.
3. Catalog and suppliers are also empty until someone with access adds them under **Vendors & Catalog** (create APIs exist; this is not a Coupa master-data migration).

Skip the UI mapping if you are only proving login + admin user CRUD. Skip `bootstrap-org` only if you do not need PR submit yet.

---

## 12. Second customer = second Turso DB + second Vercel project

Never share a URL.

```bash
# unset Acme’s TURSO_* , SESSION_SECRET, and any other generated secret first,
# or the shell guard refuses --slug beta before Turso or Vercel starts
npm run turso:customer -- --slug beta --apply
# copy the printed exports into this shell (new SESSION_SECRET — do not reuse Acme’s)
# that includes PROCUREFLOW_SECRET_SLUG=beta

# vercel:customer --apply creates/links procureflow-beta if this clone is not already linked to it
npm run vercel:customer -- --slug beta --apply
npm run provision:customer -- --with-org \
  --email admin@beta.test \
  --password 'choose-a-long-password'
```

Smoke `BASE_URL=https://procureflow-beta.vercel.app`. `vercel:customer --apply` writes the §3.1 set: production Turso URL and token on Production, preview URL and token on Preview, a separate `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` on each, and `PROCUREFLOW_TENANT=beta` on both. A key that is already there stays until you pass `--rotate`. The portal, cron, and webhook secrets are minted and are not copied from this shell.

Leaving Acme’s URL in place would serve Acme’s data as Beta.

Local SQLite pair (laptop / air-gapped only — not Vercel):

```bash
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN
export PROCUREMENT_DB_PATH="$PWD/server/data/acme.db"
npm run provision:customer -- --with-org --email admin@acme.test --password 'choose-a-long-password'
```

Do not commit `*.db` (`server/data/` is gitignored).

---

## Operator checklist (Acme)

Copy this into the ticket and tick as you go.

- [ ] Node 18+, Turso CLI logged in, GitHub + Vercel access
- [ ] Preferred: `npm run onboard:customer -- --slug acme` (dry-run) then `--apply --email … --password …` (creates/links `procureflow-acme` when this clone is not already linked to it)
- [ ] Or stepped: `npm run turso:customer -- --slug acme` (dry-run) then `--apply` — **classic libSQL**, no `--tursodb`; prints `TURSO_*` + `SESSION_SECRET` exports
- [ ] Database token stored (**not** an org JWT). Same as `turso db tokens create procureflow-acme`
- [ ] **New** Vercel project `procureflow-acme` (via `vercel project add` inside `--apply`, or the dashboard fallback). Root = repo root; build from `vercel.json`
- [ ] This checkout linked to that project (`vercel link --yes --project procureflow-acme`; skipped if already linked). Not linked to a different customer
- [ ] `npm run vercel:customer -- --slug acme` (dry-run) then `--apply` (ensure + link + Production + Preview env + redeploy)
- [ ] GitHub auto-deploy left as a separate dashboard connection if you want git-push deploys (not done by `vercel project add`)
- [ ] `DEMO_PERSONA_SWITCHER` left unset
- [ ] Laptop `export` of the same `TURSO_*` (+ `SESSION_SECRET`)
- [ ] `npm run db:migrate` then `npm run bootstrap-org` then `npm run bootstrap-admin` (or `npm run provision:customer -- --with-org --email … --password …`)
- [ ] **Did not** `npm run seed`
- [ ] First admin can sign in at the Production URL
- [ ] Extra users created in Administration → Users
- [ ] `BASE_URL=https://<acme>.vercel.app npm run smoke` exit 0
- [ ] Department heads assigned in Administration → Department Approvers after those users exist
- [ ] Secrets only in Vercel + password manager — not in git, screenshots, or chat logs

---

## Honest limits (read once)

Hand this to the customer with the URL so nobody assumes Coupa-parity.

- **SSO is optional and per customer.** Password login stays the default. OIDC or SAML, when configured on this deployment, mints the same `pf_session` cookie. Unknown IdP users are rejected unless an admin turns provisioning on. The IdP does not choose the role. `SESSION_SECRET` signs the cookie; `OIDC_CLIENT_SECRET` / `SAML_IDP_CERT` are separate and stay in that project’s env. SCIM is not implemented.
- **Session required on the P2P API.** Admin user CRUD and department-head assignment use `req.user`. Other routes do too: a body persona id cannot act as someone else. AP actions require finance or admin.
- **No `org_id` multi-tenancy.** Two customers on one Turso URL is one pile of data.
- **Persona switcher is demo-only** (`DEMO_PERSONA_SWITCHER=1`). It re-logins with the seed password. Default customer UI is login.
- **Empty tenant is empty.** No catalog, suppliers, departments, budgets, or sample PRs until you add them. Three tiers: `db:migrate` (schema only) → `bootstrap-org` (five cost centers + FY budgets; non-destructive) → `npm run seed` (**wipe**, not an overlay).
- **No department/budget create UI.** Operator path is `npm run bootstrap-org`. Map heads in Administration → Department Approvers after users exist.
- **Fiscal year 2026** is hardcoded in budget queries.
- **No cron**, no bank NACHA export, no OCR invoice capture.

Product detail: [ARCHITECTURE.md](ARCHITECTURE.md) “Known demo limits”. Full capability catalog: [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md).

---

## Troubleshooting

### Login fails: users exist, but nobody has a password

Typical of a **legacy seed from before auth** (`users` rows, empty `user_credentials`). Login returns 401. `GET /api/auth/config` has `bootstrapNeeded: false` (users exist, so the UI will **not** show Create the first admin). `npm run bootstrap-admin` exits **2** (`already has users`).

| Situation | Fix |
| --- | --- |
| Disposable demo DB | `npm run seed` — **destructive** wipe + personas + `ProcureFlow!demo` |
| At least one admin can already log in | Administration → Users → **Set password** for the others |
| Nobody can log in and you must keep going | Wipe / recreate (see rollback), then `db:migrate` → `bootstrap-admin`. Bootstrap will not run while any users exist. |

Do not paste the demo password onto a live tenant you intend to keep.

### HTTP 503 / `TursoConfigError` (missing Turso on Vercel)

The HTML setup page or JSON `{ "error": "TursoConfigError" }` means the selected Turso pair is not both visible to that deployment. Production uses `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Preview uses `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN`.

- Re-run `npm run vercel:customer -- --slug <customer> --apply` (or set both of the selected pair, then **Redeploy**).
- Smoke prints a Production+Preview / Redeploy hint in this case.
- Exactly one of the selected pair is fail-closed on the server and on the CLIs. The error names the missing variable and does not print the value. They will not open a local SQLite file. Both unset off Vercel is still local SQLite. A `file:` URL does not replace the token.

### HTTP 401 from Turso / “token rejected” (org JWT)

The token is the wrong kind (org/platform JWT, or a token for a **different** database).

```bash
turso db tokens create procureflow-acme
```

Export it and re-run `npm run vercel:customer -- --slug acme --apply` (or paste into `TURSO_AUTH_TOKEN` on Production + Preview and Redeploy). Do not use `turso auth token`.

### Preview URL broken; Production works

Preview is missing env. Re-run `npm run vercel:customer -- --slug <customer> --apply` (it sets Preview as well as Production) and Redeploy **that** Preview. Env edits do not retrofit an old Preview deployment.

### `SESSION_SECRET` missing / sessions die after Redeploy

- If unset, local/dev uses an insecure default and logs a warning. Customer / Vercel deploys **must** set it.
- Changing `SESSION_SECRET` invalidates every existing `pf_session` cookie — users sign in again. That is expected on rotate.
- Production and Preview must use a secret (they may share one per customer project; do **not** share across customers).

### Smoke fails against Vercel; laptop migrate worked

- Confirm `BASE_URL` has no trailing path (`https://….vercel.app`, not `/login`).
- Confirm you Redeployed after env changes.
- `npm run db:status` on the laptop with the same `TURSO_*` should show `turso-http` and the user count you expect.

### First deploy built before env existed

Redeploy. Do not debug the 503 as an application bug until a deployment that was **built** with the vars is Ready.

---

## Rollback / wipe / deprovision

**Local SQLite**

```bash
rm -f "$PROCUREMENT_DB_PATH" "$PROCUREMENT_DB_PATH"-wal "$PROCUREMENT_DB_PATH"-shm
npm run db:migrate
```

**Turso data wipe (irreversible, then recreate)**

This destroys the database and stands it up again. It is not deprovision — the Vercel project and its env stay. Use `offboard:customer` when the customer is going away.

```bash
turso db destroy procureflow-acme --yes
npm run turso:customer -- --slug acme --apply   # recreate + new database token + exports
# then: npm run vercel:customer -- --slug acme --apply
npm run db:migrate
npm run bootstrap-org
npm run bootstrap-admin -- --email admin@acme.test --password 'choose-a-long-password'
```

**Vercel**

- **Instant Rollback** reverts **code** only. The Turso database is not rolled back.
- Data rollback = restore a Turso dump, or recreate + migrate (+ optional destructive seed). Pointing the project at a previous database URL is a data rollback only if that DB still exists.
- Offboard does **not** delete the Vercel project. `vercel project rm` on Vercel CLI 59.26.0 has no `--yes` (`vercel project rm --help`), so the CLI will not claim a zero-click project delete. Delete the empty project in the dashboard if you want it gone (Settings → General → Delete Project).

**Deprovision Acme (preferred)**

Dry-run first (no network). `--apply` does not remove env or destroy the database unless `--confirm-slug` exactly equals the normalized slug (`acme`, not `Acme`).

```bash
npm run offboard:customer -- --slug acme
npm run offboard:customer -- --slug acme --apply --confirm-slug acme
```

What that `--apply` does, in order:

1. Stops if this checkout is linked to a **different** Vercel project. It does not retarget, does not run `vercel link`, and does not destroy the database.
2. Stops if the dump directory is inside this git checkout. The default directory is the home directory’s `tmp` folder. `--dump-dir` overrides it. No env changes and no database destroy in that case.
3. Removes the list below (`vercel env rm <key> <production|preview> --yes --project procureflow-acme`). It does not set `DEMO_PERSONA_SWITCHER`. SSO and SMTP keys stay. A key that is already absent is success. If the Vercel project is not in the current team, the command stops **before** the dump and **before** Turso destroy (`vercel switch`, then retry).

   | Target | Keys |
   | --- | --- |
   | Production | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT` |
   | Preview | `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT` |

4. Writes a SQL dump of `procureflow-acme` to a file outside this git checkout. The file is customer data and is readable only by the account that ran the command. The command does not print it. If the database is already gone, that is success and destroy is not run again. If the dump fails for another reason, the file is empty, or the dump cannot be started, the database is not destroyed. The exact dump command is in [DEPLOY_MANUAL.md](DEPLOY_MANUAL.md#9-offboarding).
5. Then `turso db destroy procureflow-acme --yes`, only after that dump file is non-empty. If the database is already gone, that is success. The preview database is not destroyed.
6. Leaves the Vercel project in place. It does not run a group-wide token invalidation. Databases that already share Turso’s default group stay there until a person recreates them.

Never seeds. Never prints secret values, tokens, database URLs, or the dump. `--db` / `--project` override the names (defaults `procureflow-<slug>`). Help: `npm run offboard:customer -- --help`.

Rotate or delete the URL, database token, `SESSION_SECRET`, and the other removed secrets in the password manager afterward. Removing them from Vercel does not revoke the Turso token. Leaving the Turso database alive after deleting the Vercel project still holds all P2P data — if you already deleted the project by hand, take your own dump, then run `turso db destroy procureflow-acme --yes` yourself.

---

## Your first RFQ in five minutes (after sourcing is switched on)

1. **Offerteaanvragen → Nieuwe offerteaanvraag.** Give it a title and a deadline (Europe/Amsterdam unless you add a zone).
2. Add the lines you want priced (description and quantity). Optionally attach a PDF specification.
3. Pick the suppliers to invite. Each needs a contact email.
4. Press **Publiceren**. If mail is configured, each supplier gets an email. Otherwise copy each link from the screen now. It is shown once and not stored.
5. Suppliers open their link, submit a quote, and may ask questions until the deadline. You cannot see their prices before the deadline.
6. After the deadline open **Vergelijking**, score the bids, and propose an award. It follows the normal approval chain.
7. When approved, press **Bestelling(en) aanmaken**, then **Uitkomst delen** to tell the bidders.

---

## Laptop demo (not a customer)

The README walkthrough still uses local SQLite + seed. That is **training**, not onboarding.

```bash
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN
npm install
npm run seed          # local server/data/procurement.db — destructive
# optional: export DEMO_PERSONA_SWITCHER=1
npm run dev           # API :5000 + Vite :3000
```

Demo login: `alice.chen@company.com` / `ProcureFlow!demo`.
