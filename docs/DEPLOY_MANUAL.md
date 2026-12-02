# ProcureFlow deploy and operations manual

This is the operator manual for one customer install. Follow it to deploy, run, update, and remove ProcureFlow without reading the application code.

Worked example: customer slug **acme**, first admin **Ada Admin** `<admin@acme.test>`. Replace those with the real slug and email. Run every `npm run` command from the **repository root** (the directory that contains the top-level `package.json`).

What the product can do is **[SYSTEM_MANUAL.md](SYSTEM_MANUAL.md)**. The long environment tables are there and in **[DEPLOYMENT.md](DEPLOYMENT.md)** (SSO in [§2.1](DEPLOYMENT.md#21-sso-oidc-or-saml-per-customer), capabilities and report definitions in [SYSTEM_MANUAL.md §3](SYSTEM_MANUAL.md#sso-oidc-or-saml) and [§5.13](SYSTEM_MANUAL.md#513-audit-and-compliance-reports)). This file is the operator procedure: deploy, run, update, and remove one customer. [CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md) and [`scripts/provision-customer.md`](../scripts/provision-customer.md) are the same install, in shorter form, and they point here.

---

## 1. Architecture of a deployment

Each customer is a separate install. There is no shared-row multi-tenancy and no `org_id` column that isolates customers inside one database. Pasting customer A’s database URL into customer B’s project merges those customers.

```
Acme  →  Turso DB procureflow-acme  →  Vercel project procureflow-acme
Beta  →  Turso DB procureflow-beta  →  Vercel project procureflow-beta
```

The git repository is the same for every customer. Isolation is the connection: a Turso URL plus database token, or (on a laptop only) a SQLite file path.

| Piece | Where it lives |
| --- | --- |
| React UI | Built by `npm run build` (Vite). Output is copied from `client/dist` to `public/`. On Vercel, the CDN serves `public/`. |
| HTTP API | One Express app. On Vercel it is the Node function [`api/index.js`](../api/index.js) (default export). Locally, [`server/src/index.js`](../server/src/index.js) listens on `PORT` (default **5000**). |
| Business logic | [`server/src/app.js`](../server/src/app.js) builds the Express app. It does not listen. |
| Schema | [`server/src/schema.sql`](../server/src/schema.sql), plus additive migrations in [`server/src/db.js`](../server/src/db.js) (`applySchema`). `vercel.json` bundles `schema.sql` with the function (`includeFiles`). |
| Customer data | One classic libSQL database on Turso, reached over HTTPS `POST /v2/pipeline`. The app does not load a native libsql addon (that crashes Vercel serverless). |
| Laptop data | SQLite via `better-sqlite3` when both Turso variables are omitted. Default file: `server/data/procurement.db`. |
| Session | httpOnly cookie `pf_session`, HMAC-SHA256 signed with `SESSION_SECRET` (not a JWT library). Lifetime 7 days. `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when `VERCEL` is set or `NODE_ENV=production`. Password login and a successful OIDC or SAML callback both set this cookie. The payload includes `sv` (`users.session_version`, default 1). A password change, admin password reset, deactivation, or role change bumps that integer and rejects older cookies (401, cookie cleared). A self-service password change, and an admin resetting their own password, set a new cookie so that tab stays signed in. An inactive password login is the same 401 as a wrong password. Inactive SSO does not set a cookie. |
| Scheduled jobs | None. The app is request-driven. There is no cron. |

Three ways the process picks a database:

| Mode | When | What you get |
| --- | --- | --- |
| Local SQLite | `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are both unset | `better-sqlite3` file (`PROCUREMENT_DB_PATH` or `server/data/procurement.db`) |
| Turso HTTP | Both Turso variables are set | `POST /v2/pipeline`. `libsql://` URLs are called as `https://…/v2/pipeline` |
| Vercel | `VERCEL` or `VERCEL_ENV` is set | Turso is required. If the selected pair is missing, the function returns HTTP 503 (HTML setup page, or JSON `{ "error": "TursoConfigError" }` on `/api/*`). It does not open a local file |

Exactly one of the selected pair (URL without token, or token without URL) refuses to connect. The error names the missing variable and does not print the value. That applies to the server and to `npm run db:migrate`, `db:status`, `bootstrap-org`, and `bootstrap-admin`. They will not open a SQLite file in that case. Production and a laptop select `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`. Preview (`VERCEL_ENV=preview`) selects `TURSO_PREVIEW_DATABASE_URL` + `TURSO_PREVIEW_AUTH_TOKEN`. Both of a pair unset is still local SQLite off Vercel. A `file:` URL does not skip the token.

Sign-in is the `pf_session` cookie for this database. Password login stores a bcrypt hash in `user_credentials`. Optional OIDC or SAML (section 8.6) resolves the IdP user to a local `users.id` and sets the same cookie. Every business API requires that session. A body or query id that names someone else (`requester_id`, `approver_id`, `received_by`, `actor_name`, and the same kind of field) is rejected. Admin user create/edit requires `role=admin`.

`SESSION_SECRET` is the HMAC key. Customer deploys, Production, Preview, and `vercel dev` must set a unique value of at least 32 characters. `vercel dev` sets `VERCEL`, so a missing secret, a secret shorter than 32 characters, or the development default refuses to boot (503 `session_secret_insecure`). A laptop `npm run dev` that does not set `VERCEL` still starts with the built-in development default.

The header persona switcher is off unless `DEMO_PERSONA_SWITCHER` is `1`, `true`, or `yes`. When it is on, choosing a person signs in again with the demo password `ProcureFlow!demo`. It does not skip the session. `npm run seed` is a destructive demo wipe of whatever database this shell points at. It is not how you create the first admin (section 6.3).

---

## 2. Prerequisites

Do this once on the operator laptop before the first customer.

Accounts and access:

- A GitHub clone of this repository (`https://github.com/pesl98/new_p2p_indirect`).
- A Vercel account that can create a project. If you belong to more than one team, you will pick one with `vercel switch` (see below).
- A Turso account that can create a database. Sign up at [turso.tech](https://turso.tech) if you do not have one.
- A password manager entry per customer for the database URL, the database token, `SESSION_SECRET`, and the first-admin password. Do not commit `.env`, tokens, or `*.db` files.

Tools:

- **Node.js 18 or newer.** `package.json` sets `"engines": { "node": ">=18" }`. Check with `node -v`.
- **npm 9 or newer** is what this runbook uses (`npm -v`). The repo does not pin an npm version beyond that.
- **Vercel CLI** and **Turso CLI**, logged in. The customer commands shell out to `vercel` and `turso` on `PATH`. You can override the binaries with `VERCEL_CLI` and `TURSO_CLI` if they are not named that.

Install and log in:

```bash
node -v
npm -v

# Turso CLI (macOS / Linux)
curl -sSfL https://get.tur.so/install.sh | bash
turso --version
turso auth login
turso auth whoami

# Vercel CLI
npm i -g vercel
vercel --version
vercel login
vercel whoami
```

`turso auth whoami` and `vercel whoami` must succeed before any `--apply`. A non-zero whoami stops the command before it creates a database, writes env vars, or destroys anything.

Team and organization:

- The scripts do **not** pass `--scope` or `--team`. They use whatever team the Vercel CLI is on right now.
- If `vercel whoami` is fine but the project lands on the wrong team, run `vercel switch`, then run the command again.
- Turso uses the organization you logged into. `turso:customer` does not switch orgs for you.

Versions these scripts were written and checked against (comments in the CLI source, not a live install on every laptop):

| Tool | Checked behavior |
| --- | --- |
| Vercel CLI **59.24.0** | `vercel project add` exits 0 when the project already exists (HTTP 409). |
| Vercel CLI **59.25.4** | `vercel inspect <deployment> --json` returns `readyState`. The scripts poll that. They do not use `inspect --wait`. |
| Vercel CLI **59.26.0** | `vercel env rm <name> <production\|preview> --yes` works. `vercel project rm` has **no** `--yes`, so offboard does not delete the project. |
| Turso CLI **v1.0.32** | `turso db destroy <name> --yes` deletes the database. That command does not take `--location` or `--instance` (those flags, when present, target one replica). Offboard dumps with `turso db shell <name> .dump` before that destroy. `turso db tokens invalidate` is group-wide and offboard does not call it. |

If a newer CLI rejects a flag, run `vercel <command> --help` or `turso <command> --help` and compare it with the commands in this manual before you improvise.

Clone and install:

```bash
git clone https://github.com/pesl98/new_p2p_indirect.git
cd new_p2p_indirect
npm install
```

`npm run build` installs the client on its own. You do not have to install `server/` and `client/` separately for a Vercel deploy. Local `npm test` needs the root install (and `better-sqlite3`, which is an optional dependency and is required for SQLite mode).

On the Vercel project, Node must also be 18 or newer. `vercel project add` uses the account default and does not set the runtime. If the first build fails on an old Node, set Project → Settings → General → Node.js Version to 18 or newer and redeploy.

---

## 3. Environment variables

The application and the operator CLIs read the variables below. Vercel also injects `VERCEL` and `VERCEL_ENV`; you do not set those yourself.

`vercel:customer` writes the [§3.1 per-environment set](CUSTOMER-DEPLOY-PLAN.md#31-per-environment-secrets): production Turso URL and token on Production only, preview URL and token on Preview only, a separate `SESSION_SECRET` on each environment, and `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` minted separately on each environment (never copied from the shell), plus `PROCUREFLOW_TENANT` (the slug) on both. Secret rows use `vercel env add --sensitive`. The tenant name does not. The CLIs never set `DEMO_PERSONA_SWITCHER`, `WEBHOOK_TARGET_URL`, or `SOURCING_ENABLED`, and they do not add a cron. They never set Vercel’s **Development** environment (`vercel env pull` / `vercel dev`). Local development uses your shell or a gitignored `.env`. Preview connects with `TURSO_PREVIEW_*` (section 4.2.1), not with the production URL or token.

`PROCUREFLOW_SECRET_SLUG` is an operator-shell label, not a Vercel variable and not a deployment requirement. `onboard:customer`, `turso:customer`, and `vercel:customer` do not write it. When the shell already holds `TURSO_AUTH_TOKEN`, `TURSO_PREVIEW_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, or `WEBHOOK_SIGNING_SECRET`, the label must equal `--slug` or the command exits before it starts Turso or Vercel. A `TURSO_DATABASE_URL` whose host is another customer (for example `procureflow-beta…` with `--slug acme`) is the same refusal, and the same rule applies to `TURSO_PREVIEW_DATABASE_URL` (`procureflow-<slug>-preview`) when that variable is set. The error names the variable and the slug. It does not print the secret, the token, or the URL.

| Variable | Purpose | Required? | Vercel environments | Secret? | How it is produced |
| --- | --- | --- | --- | --- | --- |
| `TURSO_DATABASE_URL` | libSQL URL of this customer’s **production** database (usually `libsql://…`). | Required on Vercel Production. Required locally if you want Turso. Must be set together with the token. | **Production only.** `vercel:customer` does not copy it to Preview. Not set on Development by the scripts. | Sensitive (`vercel env add --sensitive`). It names the database. | `turso db show procureflow-<slug> --url`, printed by `npm run turso:customer -- --apply`, or read again by `vercel:customer --apply` when the shell does not already hold it. |
| `TURSO_AUTH_TOKEN` | Database token for the production URL. | Required on Production together with the URL. An org or platform JWT is the wrong kind and returns Turso HTTP 401 (the app surfaces that as 503). | **Production only.** Not copied to Preview. It must differ from `TURSO_PREVIEW_AUTH_TOKEN`. Not set on Development by the scripts. | Yes. Sensitive. | `turso db tokens create procureflow-<slug>`. Not `turso auth token`. |
| `TURSO_PREVIEW_DATABASE_URL` | libSQL URL of this customer’s **preview** database, `procureflow-<slug>-preview`. | Required when `VERCEL_ENV=preview`. | **Preview only.** Do not set it on Production. | Sensitive. It names the database. | `turso db show procureflow-<slug>-preview --url`, run by `vercel:customer --apply` when the shell does not already hold it. |
| `TURSO_PREVIEW_AUTH_TOKEN` | Database token for the preview URL. | Required on Preview together with the preview URL. | **Preview only.** | Yes. Sensitive. | `turso db tokens create procureflow-<slug>-preview`, run by `vercel:customer --apply`. |
| `TURSO_PRODUCTION_DATABASE_URL` | The production libsql URL, used only to compare hosts. No token. | Optional. Set it on Preview when the production URL is not already there as `TURSO_DATABASE_URL`. A preview pair alone is enough to boot. | **Preview.** Optional on Production (ignored). | Treat as sensitive. It names the production database. | The same value as production `TURSO_DATABASE_URL`. |
| `ALLOW_PREVIEW_PRODUCTION_DATABASE` | Escape hatch. The only value that does anything is the exact word `allow`. | Leave unset. `1` and `true` do nothing. Ignored when a valid preview database is configured. | Preview, and only if you accept Preview serving the production database because it has no valid preview database. The process logs an error every time it loads config. | No. | Do not set it for a customer. |
| `SESSION_SECRET` | HMAC key for the `pf_session` cookie. | Required for a customer deploy, for Production, for Preview, and for `vercel dev`. At least 32 characters, and not the development default. A laptop `npm run dev` without `VERCEL` may omit it. `turso:customer`, `onboard:customer`, and `vercel:customer` refuse a shorter value already in the shell and do not print it. | Production and Preview, each with its own value. Also the Development environment when you run `vercel dev`. Do not reuse the production value on Preview, and do not reuse it across customers. | Yes. Sensitive. | 32-byte hex (64 characters). `vercel:customer --apply` mints one per environment. A shell value of at least 32 characters is used for Production only. Preview always gets a different mint. `turso:customer --apply` still mints the shell value unless one is already exported. Or: `openssl rand -hex 32`. |
| `PROCUREFLOW_TENANT` | Customer slug for this deployment. | Written by `vercel:customer` on Production and Preview. The running app does not read it yet. | Production and Preview, same slug. Not a secret. | No. Plain env, not `--sensitive`. | The normalized `--slug`. |
| `BOOTSTRAP_TOKEN` | Optional gate for `POST /api/auth/bootstrap`. | Leave unset. Unset disables that route (`403 bootstrap_disabled`) and is not required at boot. `/api/health` does not read it. A value shorter than 32 characters is ignored and warned at startup. The value is never logged. | Not written by the customer CLIs. Set it yourself only if you want the optional HTTP path, on Production (and Preview, if you use it there). | Yes. | 32-byte hex, same generator as `SESSION_SECRET`. The request sends it as `X-Bootstrap-Token`. `npm run bootstrap-admin` does not read it. |
| `DEMO_PERSONA_SWITCHER` | Shows the header persona switcher when the value is `1`, `true`, or `yes`. Any other value, including unset, `0`, `false`, and `no`, leaves it off. | Optional. Leave unset on a live customer. | Do not set it for a real customer. The CLIs will not copy it to Vercel even if it is set in your shell. | No. | Set the shell variable yourself only for a training demo. |
| `PROCUREMENT_DB_PATH` | SQLite file path. Used only when both Turso variables are unset. | Optional locally. Do **not** set it on Vercel. Serverless has no durable disk. | Leave unset on Vercel. | The file holds all P2P data. Do not commit it. | A path you choose, for example `server/data/acme.db`. Default is `server/data/procurement.db`. |
| `BCRYPT_ROUNDS` | bcrypt cost for new password hashes. Default **10**. A non-integer or a value below 4 falls back to 10. | Optional. | Not written by the CLIs. Set on Production and Preview only if you need a different cost. | No. | An integer you choose. |
| `PORT` | Local listen port. Default **5000**. | Optional locally. | Vercel assigns the function port. Do not set this for a customer project. | No. | |
| `NODE_ENV` | When `production`, the session cookie is `Secure` and an insecure `SESSION_SECRET` refuses to boot (`session_secret_insecure`). | Optional locally. | Vercel sets this for Production and Preview. | No. | |
| `BASE_URL` | Origin for `npm run smoke` and the “next step” line from provision. Default `http://127.0.0.1:5000`. | Smoke / provision messages only. The running app does not read it. | Do not put this on the Vercel project as an app secret. | No. | `https://procureflow-<slug>.vercel.app` or your custom domain, with no path. |
| `SMOKE_EMAIL` | Optional login check for smoke. Overridden by `--email`. | Smoke only. | No. | No. | The first-admin email. |
| `SMOKE_PASSWORD` | Password for that login check. Overridden by `--password`. | Smoke only, and only together with an email. | No. | Yes. | The first-admin password. |
| `SMOKE_TIMEOUT_MS` | Per-request timeout for smoke. Default **15000**. Non-positive values fall back to the default. `--timeout` / `--timeout-ms` overrides it. | Smoke only. | No. | No. | Milliseconds. |
| `VERCEL_READY_TIMEOUT_MS` | How long `vercel:customer --apply` and `onboard:customer --apply` wait for Production `readyState` READY. Default **240000** (4 minutes). Non-numeric or non-positive values fall back to the default. | Operator CLI only. The app does not read it. | No. | No. | Milliseconds. The poll interval is 5 seconds and is not configurable. |
| `VERCEL` | Set by Vercel. The app treats this as serverless and requires Turso. Also forces a `Secure` cookie. | Automatic. | Injected. | No. | Vercel. |
| `VERCEL_ENV` | Set by Vercel (`production`, `preview`, or `development`). Also counts as “on Vercel”. | Automatic. | Injected. | No. | Vercel. |
| `TURSO_CLI` | Path or name of the Turso binary. Default `turso`. | Optional. | No. | No. | |
| `VERCEL_CLI` | Path or name of the Vercel binary. Default `vercel`. | Optional. | No. | No. | |
| `PROCUREFLOW_LIBSQL_HTTP` | Read into an internal `preferHttp` flag. The database open path still uses HTTP whenever Turso is selected. It does not load a native addon. | Leave unset. | Do not set it on Vercel. | No. | |
| `WEBHOOK_TARGET_URL` | HTTPS URL that receives signed webhooks for this customer. | Optional. Required only when you want delivery. `http` is allowed for localhost only. | Production and Preview. Not written by the CLIs. | Treat as sensitive if the URL contains a token. | You set it. The API returns the host only, never the URL. |
| `WEBHOOK_SIGNING_SECRET` | HMAC-SHA256 key for `X-ProcureFlow-Signature`. | Optional for delivery. Delivery also needs `WEBHOOK_TARGET_URL`. A missing secret skips signing. | Production and Preview, each with its own value. | Yes. Never stored in the database and never returned by the API. Sensitive. | 32-byte hex (64 characters). `vercel:customer --apply` mints one per environment and does not copy a shell value. |
| `CURRENCY` | Deployment currency for display, audit text, exports, and money-bearing webhooks. Allowlist: `EUR` (default) or `USD`. | Optional. Leave unset for EUR. Any other value refuses to boot (503). It does not convert stored cents. | Production and Preview. Not written by the CLIs. | No. | `EUR` or `USD`. |
| `INVOICE_OCR_PROVIDER` | `gateway` turns on PDF invoice upload. Any other value, including unset, leaves upload disabled. | Optional. Leave unset until you want the finance inbox to accept PDFs. | Production and Preview. Not written by the CLIs. | No. | `gateway` |
| `INVOICE_OCR_MODEL` | AI Gateway model id sent the PDF. Required together with the provider. | Optional. Required only when the provider is `gateway`. | Production and Preview. | No. | A current vision model id from the gateway catalog, such as `google/gemini-2.5-flash`. |
| `AI_GATEWAY_API_KEY` | Credential for the AI Gateway when the function is not on Vercel OIDC. | Optional on Vercel (OIDC). Required for a laptop that should call the gateway. | Production and Preview if you do not use OIDC. | Yes. | Vercel AI Gateway dashboard. The app never returns it. |
| `INVOICE_PDF_MAX_BYTES` | Raw PDF size cap. Default and maximum **4194304** (4 MiB). | Optional. | Production and Preview. | No. | An integer from 5 through 4194304. Anything else uses 4 MiB. |
| `INVOICE_OCR_TIMEOUT_MS` | Per-attempt OCR timeout. Default **20000**. One retry after 1 second. | Optional. | Production and Preview. | No. | Integer ≥ 1000, clamped to **24500** so two attempts fit in the 60s upload function. Anything else uses 20000. |
| `INVOICE_PROPOSAL_UPLOADS_PER_MINUTE` | Signed-in PDF uploads per user. Default **10**. | Optional. | Production and Preview. | No. | Integer 1–600. Anything else uses 10. API keys keep their own limit. |
| `INVOICE_PROPOSAL_SOD` | `enforce` (default) or `off`. | Optional. | Production and Preview. | No. | `off` is for a single-person tenant only. |
| `SOURCING_ENABLED` | Turns buyer RFQ drafts on. `1`, `true`, or `yes` (any case). Unset, empty, `0`, `false`, `no`, or anything else is off. | Optional. Leave unset until this customer should author RFQs. | Production only until a customer runs a live RFQ. Preview stays off. Not written by the CLIs. | No. | `1` |
| `SOURCING_PDF_MAX_BYTES` | Raw PDF cap for buyer and supplier RFQ attachments. Default and maximum **4194304** (4 MiB). | Optional. Only read when sourcing is on. | Same environment as `SOURCING_ENABLED`. | No. | An integer from 5 through 4194304. Anything else uses 4 MiB. |
| `PORTAL_TOKEN_SECRET` | HMAC secret for supplier magic links. Minimum 32 characters (`sourcingPortalTokens.js`). Shorter or unset is **503** `portal_not_configured`. | Required to publish an RFQ or open `/api/portal` once `SOURCING_ENABLED` is on. The flag itself is still operator-set. | Production and Preview, each with its own value. Preview sourcing stays off until you set `SOURCING_ENABLED` there. | Yes. Sensitive. | 32-byte hex. `vercel:customer --apply` mints one per environment and does not copy a shell value. |
| `MAIL_PROVIDER` | `none` (default, buyer copies the link) or `smtp`. | Optional. | Same environment as sourcing, if mail is wanted. | No. | Anything else is treated as not configured and the send is skipped. |
| `MAIL_FROM` | From address for invitation, deadline, and cancellation mail. | Required only when `MAIL_PROVIDER=smtp`. | With the SMTP URL. | No. | A mailbox the customer's relay will send as. |
| `MAIL_SMTP_URL` | Customer SMTP relay, `smtp://` (STARTTLS) or `smtps://`. | Required only when `MAIL_PROVIDER=smtp`. | With `MAIL_FROM`. | No. | Include credentials in the URL. They are not written by the CLIs. |
| `APP_BASE_URL` | Public origin of this deployment, no path (`https://inkoop.acme.nl`). Builds supplier portal links and is the origin CORS allows. | Required with `SOURCING_ENABLED`. | Production, and Preview if it runs RFQs. | No. | Your custom domain or the `*.vercel.app` URL. |
| `APP_NAME` | Customer name shown at the top of the supplier portal. Default `ProcureFlow`. | Optional. | Same as sourcing. | No. | A short name. |
| `MAIL_REPLY_TO` | Reply-To header on RFQ mail. | Optional. | With the SMTP settings. | No. | A mailbox the buyers read. |
| `CRON_SECRET` | Bearer secret for `GET`/`POST /api/sourcing/tick`. The route compares it in constant time and answers 401 while it is unset. | Optional for a schedule. `vercel.json` has no cron. The secret is minted so the route is not left without a key. | Production and Preview, each with its own value. | Yes. Sensitive. | 32-byte hex. `vercel:customer --apply` mints one per environment and does not copy a shell value. A Vercel cron, if you add one later, sends it as `Authorization: Bearer …`. |
| `CORS_ORIGINS` | Extra browser origins (comma separated) that may call the buyer API with cookies. `APP_BASE_URL` is always allowed. Same-origin needs nothing. | Optional. | Production and Preview. | No. | `https://admin.acme.nl,https://app.acme.nl` |
| `SOURCING_AWARD_SOD_THRESHOLD_CENTS` | Award value in cents above which the RFQ owner, the proposer, and users with a declared conflict cannot approve the award. Default 100000 (€ 1.000), clamped to at most 1000000 (€ 10.000). | Optional. | Production. | No. | An integer number of cents. |
| `FISCAL_YEAR` | Pins the fiscal year used for budgets. Unset means the current calendar year. It must match `budgets.fiscal_year`. | Optional. | Production and Preview. | No. | `2026` |
| `TRUST_PROXY` | `1`, `true`, or `yes` makes Express trust the first proxy hop, so rate limits see the real client address. | Optional. Set on Vercel. | Production and Preview. | No. | `1` |

### 3.1 SSO and login flags the CLIs do not write

`onboard:customer` and `vercel:customer` write the §3.1 set: the Turso pair for that environment, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, and `PROCUREFLOW_TENANT`. They never set `DEMO_PERSONA_SWITCHER`, any `IDENTITY_PROVIDER` / `OIDC_*` / `SAML_*` / `SSO_*` / `APP_BASE_URL` / `LOCAL_LOGIN` key, `WEBHOOK_TARGET_URL`, `SOURCING_ENABLED`, or `CURRENCY` (unset means EUR). Set those yourself on **that** customer’s project (Production and Preview), then redeploy. Column-by-column notes are already in [DEPLOYMENT.md §2.1](DEPLOYMENT.md#21-sso-oidc-or-saml-per-customer) and [SYSTEM_MANUAL.md §3](SYSTEM_MANUAL.md#sso-oidc-or-saml). Webhooks are [§8.8](#88-integrations). This checklist is the operator decision, not a second copy of those tables.

| Decision | What to set |
| --- | --- |
| Live customer, password login only | Leave `IDENTITY_PROVIDER` unset or set `local`. Leave `DEMO_PERSONA_SWITCHER`, `OIDC_ALLOW_INSECURE`, and `SAML_ALLOW_INSECURE` unset. |
| Password form | `LOCAL_LOGIN` unset, `1`, `true`, or `yes` (default **on**). `0`, `false`, or `no` disables `POST /api/auth/login` with **403** `local_login_disabled`. It does not open an unsigned path. Any other value is unrecognized and also disables password login. |
| Turn SSO on | `IDENTITY_PROVIDER=oidc` or `saml`, plus `APP_BASE_URL` (this customer’s origin, no path, for example `https://procureflow-acme.vercel.app`). Any other provider value fails closed. |
| OIDC required | `OIDC_ISSUER` (HTTPS), `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`. |
| OIDC optional | `OIDC_REDIRECT_URI` (default `{APP_BASE_URL}/api/auth/oidc/callback`). `OIDC_SCOPES` (default `openid email profile`; must include `openid`). Register the redirect URL on the IdP. |
| SAML required | `SAML_ENTRY_POINT` (HTTPS), `SAML_IDP_CERT`, `SAML_IDP_ISSUER`, `SAML_SP_ENTITY_ID`. |
| SAML optional | `SAML_ACS_URL` (default `{APP_BASE_URL}/api/auth/saml/acs`). `SAML_AUDIENCE` (default the SP entity id). `SAML_WANT_ASSERTIONS_SIGNED` (default true). `SAML_WANT_RESPONSE_SIGNED` (default false). Setting **both** false is rejected. Give the IdP `GET /api/auth/saml/metadata`. The IdP **posts** the assertion to the ACS URL. |
| Unknown IdP users | Off by default. `SSO_PROVISIONING` unset or `0`. Optional `SSO_DEFAULT_ROLE` is one of `requester`, `approver`, `procurement`, `finance`, `admin`. The role never comes from an IdP claim. The first admin is still bootstrap (section 6.3), because a just-in-time user is not an admin unless you set that role yourself. |

IdP client secrets and certificates live only in that customer’s environment. The database row `tenant_settings` stores the provisioning switch and the default role, not those secrets. Missing or invalid SSO settings leave `ssoReady` false. OIDC and SAML start/callback set no cookie. A client that sends `Accept: application/json` gets **503** `sso_not_configured`. A browser request, when `APP_BASE_URL` is set, is redirected to `/?sso_error=sso_not_configured`. How to turn provisioning on after go-live is section 8.6.

Template with the same names and no secret values: [`.env.example`](../.env.example).

Changing any of the three customer variables on Vercel does nothing to a deployment that is already built. You must redeploy. `vercel:customer --apply` does that and waits until the new Production deployment is Ready.

---

## 4. Turso

One classic libSQL database per customer. Name: `procureflow-<slug>` (lowercase). Override with `--db` if you must. Pass that same `--db` to `vercel:customer` when you run it by itself. `onboard:customer` passes it through. `--db` is the Turso database the shell URL must name. It does not rename the Vercel project. Do not pass `--tursodb`. That flag selects a different Turso engine. ProcureFlow talks HTTP `/v2/pipeline` to classic libSQL only. `turso:customer` and `onboard:customer` exit with an error if you pass `--tursodb`.

Slug rules (the CLIs normalize to lowercase): letters, numbers, and hyphens; cannot start or end with a hyphen; at most 48 characters. Example: `acme`. The database name is at most 64 characters.

### 4.1 Create the database, URL, and token

Prefer the wrapper. Dry-run first. It prints the plan and does not call Turso.

```bash
npm run turso:customer -- --slug acme
npm run turso:customer -- --slug acme --apply
```

`--apply` requires the Turso CLI and a successful `turso auth whoami`. It then runs, in order, creating only what is missing:

```bash
turso auth whoami
turso group list
turso group create procureflow-acme       # only if the group is missing; add --location only when you passed --location
turso db show procureflow-acme
turso db create procureflow-acme --group procureflow-acme
turso db show procureflow-acme-preview
turso db create procureflow-acme-preview --group procureflow-acme
turso db show procureflow-acme --url
turso db tokens create procureflow-acme   # production database token, not an org JWT
```

Both `turso db create` lines are classic libSQL. They never pass `--tursodb`. They always pass `--group procureflow-acme`. A new database is never created in the org default group.

If the group or either database already exists, it is reused. This command never destroys a database, never calls `turso db tokens invalidate` or `turso db destroy`, never migrates, never seeds, and never calls Vercel. It prints the preview database name and the env names `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN` for a later step. It does not mint a preview token and does not write preview env on Vercel.

It prints shell exports. Copy them into this shell and into the password manager:

```bash
export TURSO_DATABASE_URL='libsql://…'
export TURSO_AUTH_TOKEN='…'
export SESSION_SECRET='…'
export PROCUREFLOW_SECRET_SLUG='acme'
```

`--json` redacts the token and `SESSION_SECRET` to the last 4 characters. The full `export` lines are still printed on human stdout after `--apply`. `PROCUREFLOW_SECRET_SLUG` is the customer slug. It is not a secret. Copy it with the other lines. The next `vercel:customer` or `onboard:customer` for a different slug refuses this shell until you unset the other customer’s URL, token, and generated secrets (`SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`) or set `PROCUREFLOW_SECRET_SLUG` to that slug. The refusal names the variable and the slug and does not print values. It happens before any Turso or Vercel process starts. A preview URL already in the shell is checked the same way: its host must be `procureflow-<slug>-preview`.

`SESSION_SECRET` is a new 32-byte hex string unless that variable is already set in the environment. If it is set, the command reuses it and says so. It does not silently rotate. A secret already set must also have `PROCUREFLOW_SECRET_SLUG` equal to this slug.

### 4.2 Region and group

`turso:customer` and the Turso step of `onboard:customer` create or reuse group `procureflow-<slug>`, then create or reuse `procureflow-<slug>` and `procureflow-<slug>-preview` in that group. `--db` changes the production database name and the preview name (`<db>-preview`). The group name stays `procureflow-<slug>`.

`--location <code>` is optional. It is passed only to `turso group create`, and only when you set it. No location is hard-coded. `vercel.json` has no `regions` key. An existing group is not moved. If the group already exists in another location, the command says so and continues.

Before any create, `--apply` runs `turso group list`. When a group quota can be read from that output, or you pass `--max-groups <n>` (or set `TURSO_MAX_GROUPS`), and one new group would exceed it, the command exits non-zero. It does not create the databases in the default group to get around the quota. `TURSO_MAX_GROUPS` is an optional operator override. It is not a deployment variable. The running app does not read it. If the CLI prints no quota and you do not set an override, `--apply` still creates the customer group rather than the default group.

Databases that already live in Turso’s default group stay there until a person recreates them. `turso:customer` reuses them and reports the group. It does not move them, does not destroy them, and does not call `turso db tokens invalidate` on that group. Invalidating tokens there would sign every customer that still shares the default group out of their database. Recreate is manual: dump, create the database in `procureflow-<slug>`, restore, then point the Vercel project at the new URL. Do that one customer at a time.

### 4.2.1 Preview database (separate from production)

Sprint 8.0 refuses to serve when `VERCEL_ENV=preview` would use the production database. `turso:customer` and the Turso step of `onboard:customer` create or reuse `procureflow-<slug>-preview` in group `procureflow-<slug>` (section 4.2). They do **not** write `TURSO_PREVIEW_DATABASE_URL` or `TURSO_PREVIEW_AUTH_TOKEN`, and they do **not** mint a preview token. Set those two on Vercel Preview by hand, below, until a later sprint. `vercel:customer` still copies the production URL, the production token, and `SESSION_SECRET` onto Preview. That copy is not the preview connection.

**Create**

| | |
| --- | --- |
| Name | `procureflow-<slug>-preview` (example: `procureflow-acme-preview`) |
| Engine | Classic libSQL. Do not pass `--turso` or `--tursodb`. |
| Region | The same group and primary location as `procureflow-<slug>`. |

The wrapper creates the preview database in the same group as production. Pass `--location` only when you want that code on `turso group create`. Do not pass `--tursodb`, and do not create the preview database in the default group.

```bash
npm run turso:customer -- --slug acme --apply
# equivalent creates, only if missing:
# turso group create procureflow-acme
# turso db create procureflow-acme --group procureflow-acme
# turso db create procureflow-acme-preview --group procureflow-acme
```

The preview URL and a preview database token are still set by hand for Vercel Preview:

```bash
turso db show procureflow-acme-preview --url
turso db tokens create procureflow-acme-preview   # database token, not an org JWT; not minted by turso:customer
```

**Vercel environment variables**

Set these on the existing project. Do not create a second Vercel project for preview. Saving env does not change a deployment that is already built; redeploy Preview after the save.

| Variable | Production | Preview | Development |
| --- | --- | --- | --- |
| `TURSO_DATABASE_URL` | Production URL. Required. | Do not use as the connection. Compared when present (`vercel:customer` copies it). On this project it was Production-only; leave it unset on Preview unless you want the host check. | Unset. Local sqlite, as today. |
| `TURSO_AUTH_TOKEN` | Production token. Required. | Not used to connect. Compared when present. | Unset. |
| `TURSO_PREVIEW_DATABASE_URL` | Do not set. | Preview URL. Required. | Do not set. |
| `TURSO_PREVIEW_AUTH_TOKEN` | Do not set. | Preview token. Required. | Do not set. |
| `TURSO_PRODUCTION_DATABASE_URL` | Do not set. | Optional production URL, no token. Use it for the host check when `TURSO_DATABASE_URL` is unset on Preview. | Do not set. |
| `SESSION_SECRET` | Unchanged. At least 32 characters. | Unchanged. The CLI still sets it. At least 32 characters. | Required for `vercel dev`, at least 32 characters. `vercel dev` sets `VERCEL`, so a missing, short, or default secret refuses to boot (503 `session_secret_insecure`). |
| `ALLOW_PREVIEW_PRODUCTION_DATABASE` | Do not set. | Do not set. Exact `allow` serves production only when Preview has no valid database of its own, and that is logged as an error. | Ignored. |

The preview URL and token are enough to boot. Preview does not 503 merely because `TURSO_PRODUCTION_DATABASE_URL` and `TURSO_DATABASE_URL` are absent, and it does not open local SQLite. When a production URL is visible, the hosts are compared after normalisation: lower case, no scheme (`libsql`, `https`, `http`, `wss`), no path, no query. `name.turso.io` and `name.<region>.turso.io` are the same database. When `TURSO_AUTH_TOKEN` is visible, it must differ from the preview token. A missing preview URL or token returns **503** and logs `ProcureFlow preview database refused: …`. `GET /api/health` returns that reason (`code` is `preview_db_unconfigured`, `preview_db_matches_production`, or `preview_db_token_matches_production`). It does not include the token.

On `new-p2p-indirect`, Production is the only environment that had `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Preview had no Turso variables until the preview URL was added. A Preview deploy of main in that shape, including the 7b deployments `f94a732` and `2496b85`, hits `createApp` with `VERCEL_ENV=preview` and no Turso pair. That returns the 503 configuration page and never calls `getDb()`, so it does not open `server/data/procurement.db`, a file under `/tmp`, or the production database. Those previews most likely never touched production. The guarded `pdf_bytes` check stays in this release anyway.

Production (`VERCEL_ENV=production`) and a laptop with `VERCEL_ENV` unset keep using `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` or local SQLite, exactly as before.

**Schema and demo data**

From a laptop, point the process at the preview database. Do not export the production token.

```bash
export VERCEL_ENV=preview
export TURSO_PREVIEW_DATABASE_URL='libsql://…'          # procureflow-<slug>-preview
export TURSO_PREVIEW_AUTH_TOKEN='…'
export TURSO_PRODUCTION_DATABASE_URL='libsql://…'       # optional; host check only, no token
unset TURSO_DATABASE_URL
unset TURSO_AUTH_TOKEN
npm run db:migrate          # do not pass --turso; that flag demands TURSO_DATABASE_URL
npm run db:seed:preview
```

`db:migrate` applies the schema to whichever database `VERCEL_ENV=preview` selected (the preview URL). Do not pass `--turso`: that flag requires `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` and fails closed when they are unset. `db:seed:preview` loads the same demo personas as `npm run seed` (password `ProcureFlow!demo`) in short batches, so the load is not one interactive Turso transaction. A second run sees `elena.rostova@company.com` and changes nothing. If the database already has other users or departments, it refuses. It does not drop tables. The demo password is public. Keep Vercel Deployment Protection on for that Preview.

`npm run seed` is still the destructive local wipe. Do not point it at production, and do not use it for this preview path.

### 4.3 Schema on an empty database

Creating the Turso database does not create tables. Apply the schema from the laptop with the same `TURSO_*` exports:

```bash
npm run db:migrate -- --turso
npm run db:status
```

`db:migrate` runs `schema.sql` and the additive migrations (`CREATE TABLE IF NOT EXISTS`, `ALTER`, and a few table rebuilds, including `users.status` and `user_credentials`). The same run creates `compliance_audit_events` and the append-only triggers on `audit_logs`, `sso_login_events`, `sso_assertion_uses`, and that ledger (`CREATE TRIGGER IF NOT EXISTS`). An existing customer database gets them on the next `npm run db:migrate` or the next process start. There is no separate SQL file to apply by hand. Those four tables reject `UPDATE` and `DELETE` (section 9). It does not load cost centers or demo people unless you pass `--seed`.

`db:status` prints the mode (`turso-http` or `sqlite`), how many expected tables exist, and the user count. It does not apply schema and it never prints `TURSO_AUTH_TOKEN`. A new customer should show **0 users**.

The first request on Vercel also calls `applySchema`. Prefer `db:migrate` so you see success or failure before you hand anyone the URL.

A migrate with no org skeleton leaves `departments` and `budgets` empty. Purchase-request submit then fails closed. The org skeleton is `npm run bootstrap-org` (section 6.3), not migrate.

### 4.4 Token rotation

Mint a new database token. This does not revoke the old one.

```bash
turso db tokens create procureflow-acme
export TURSO_AUTH_TOKEN='…'          # the new token
export PROCUREFLOW_SECRET_SLUG='acme'
# keep the existing TURSO_DATABASE_URL and SESSION_SECRET
npm run vercel:customer -- --slug acme --apply --rotate
```

`--apply` writes a key that is not already set on Production and Preview, then redeploys. An existing key is left untouched. `--rotate` is what replaces it (`vercel env add` receives `--force` only then). `npm run turso:customer -- --slug acme --apply` also mints a new token (and reuses `SESSION_SECRET` if it is already exported and `PROCUREFLOW_SECRET_SLUG` is `acme`). You still have to push the new token with `vercel:customer --rotate`.

After the new deployment is Ready, revoke the old token in Turso if `turso db tokens --help` offers an invalidate or revoke command. These scripts do not run one. Removing the variable from Vercel does not revoke it either.

### 4.5 Backups, restore, and point-in-time

These scripts do not restore a dump, and they do not schedule backups. `offboard:customer --apply` is the exception: it writes one SQL dump outside this git checkout immediately before it destroys the production database (section 9). It does not restore that file.

What you can do with the tools this repo actually calls:

- **Code rollback** is Vercel Instant Rollback (section 5.6). It does not put database rows back.
- **Data rollback** means a dump you took yourself and restore outside this app, or pointing the Vercel project at a different Turso database that still exists, or destroying the database and creating an empty one (the data is gone).
- **`turso db destroy procureflow-acme --yes`** deletes that database. On Turso CLI v1.0.32 it does not take `--location` or `--instance`. Offboard uses this form and deletes the whole database name.

Point-in-time restore, extra replicas, and scheduled backups are Turso product features. They are not in `package.json`. If your Turso plan includes them, enable them in the Turso dashboard for **each** customer database and confirm the commands with `turso --help`. A database created by `turso:customer` does not turn those features on for you.

`offboard:customer --apply` writes that dump itself, outside the git checkout, and does not print it. If the dump fails, the database is not destroyed. A manual `turso db destroy` does not write a dump: take one yourself first. After destroy, ProcureFlow cannot reconstruct the database.

### 4.6 Destroy

```bash
turso db destroy procureflow-acme --yes
```

Prefer `npm run offboard:customer` (section 9) when the customer is leaving. That removes the per-target env list, writes a SQL dump outside this checkout, then destroys the production database. It does not destroy the preview database and it does not invalidate tokens. A bare `turso db destroy` leaves the Vercel project and its env pointing at a database that no longer exists.

### 4.7 Costs and limits

This repository does not record Turso or Vercel prices, storage quotas, or row limits. Budget for **one Turso database and one Vercel project per customer**. There is no shared database you can use to reduce that count. The app configures no Vercel Cron.

---

## 5. Vercel

One Vercel project per customer. Default name: `procureflow-<slug>`. Override with `--project`. Do not add a second customer as another domain on an existing ProcureFlow project.

### 5.1 Create and link the project

`onboard:customer --apply` and `vercel:customer --apply` do this before they write env. Checked against Vercel CLI 59.x:

```bash
vercel project add procureflow-acme
vercel link --yes --project procureflow-acme
```

| This checkout | What `--apply` does |
| --- | --- |
| No `.vercel/project.json` | `vercel project add` (create, or reuse if the CLI says it already exists), then `vercel link --yes --project procureflow-acme` |
| Already linked to `procureflow-acme` | Skips both |
| Linked to a different project | Stops. Does not retarget. Does not change that other project’s env |

`vercel project add` only creates the project. It does not import GitHub and it does not turn on git-push deploys. Production is deployed from this laptop (`vercel deploy --prod` or `vercel redeploy`). If you want `git push` to deploy, connect the GitHub repo once in the Vercel dashboard for that project. These commands cannot do that connection reliably, so do not expect it to happen by itself.

Root directory is the repository root. The build command is already in [`vercel.json`](../vercel.json): `npm run build`. Framework is unset (`null`). There is no cron.

What a deploy does:

1. `npm run build` installs the client, runs Vite, deletes `public/`, and copies `client/dist` into `public/`.
2. Deploys `api/index.js` as the Node function for `/api`, and `api/invoice-proposal-upload.js` for PDF invoice uploads (`maxDuration` 60). Both include `server/src/schema.sql`.
3. Rewrites a `Content-Type: application/pdf` post on the two upload URLs to the upload function, and every other `/api/(.*)` path to `api/index.js`.
4. Serves `public/` from the CDN. `express.static` is ignored on Vercel, so the UI must be in `public/`.

`api/index.js` has to live under `api/`. A `vercel.json` `functions` key of `app.js` at the repo root fails on CLI 59 with `unmatched-function-pattern`.

Dashboard fallback, if `project add` cannot run: Add New → Project, name `procureflow-acme`, root = repository root, then re-run the CLI. Do not attach Acme to another customer’s project.

### 5.2 Environment variables from the CLI

Dry-run prints the plan and does not call Vercel or Turso. `--apply` mints what Production and Preview still need. It does not copy a production secret onto Preview. The checklist is [CUSTOMER-DEPLOY-PLAN.md §3.1](CUSTOMER-DEPLOY-PLAN.md#31-per-environment-secrets).

```bash
npm run vercel:customer -- --slug acme          # dry-run, no network
npm run vercel:customer -- --slug acme --apply
npm run vercel:customer -- --slug acme --apply --rotate   # replace keys that already exist
```

`PROCUREFLOW_SECRET_SLUG=acme` is required when a token or generated secret is already in the shell (section 4.1). A production URL and token already in the shell are used for Production only. Preview URL and token are read from `procureflow-acme-preview` when the shell does not already hold a distinct pair. `--apply` checks `vercel whoami`, ensures the project and link, then lists names with `vercel env ls production` and `vercel env ls preview`. That listing is not printed. Only names are read. Values are not read back.

A missing name is added without `--force`. Secrets use `--sensitive`. `PROCUREFLOW_TENANT` does not:

```bash
printf '%s' "$TURSO_DATABASE_URL" | vercel env add TURSO_DATABASE_URL production --yes --sensitive
printf '%s' "$TURSO_AUTH_TOKEN"   | vercel env add TURSO_AUTH_TOKEN production --yes --sensitive
printf '%s' "$SESSION_SECRET"     | vercel env add SESSION_SECRET production --yes --sensitive
printf '%s' '<minted PORTAL_TOKEN_SECRET>' | vercel env add PORTAL_TOKEN_SECRET production --yes --sensitive
printf '%s' '<minted CRON_SECRET>' | vercel env add CRON_SECRET production --yes --sensitive
printf '%s' '<minted WEBHOOK_SIGNING_SECRET>' | vercel env add WEBHOOK_SIGNING_SECRET production --yes --sensitive
printf '%s' 'acme'                | vercel env add PROCUREFLOW_TENANT production --yes
turso db show procureflow-acme-preview --url
turso db tokens create procureflow-acme-preview
printf '%s' '<preview url>'       | vercel env add TURSO_PREVIEW_DATABASE_URL preview --yes --sensitive
printf '%s' '<preview token>'     | vercel env add TURSO_PREVIEW_AUTH_TOKEN preview --yes --sensitive
printf '%s' '<other SESSION_SECRET>' | vercel env add SESSION_SECRET preview --yes --sensitive
printf '%s' '<other PORTAL_TOKEN_SECRET>' | vercel env add PORTAL_TOKEN_SECRET preview --yes --sensitive
printf '%s' '<other CRON_SECRET>' | vercel env add CRON_SECRET preview --yes --sensitive
printf '%s' '<other WEBHOOK_SIGNING_SECRET>' | vercel env add WEBHOOK_SIGNING_SECRET preview --yes --sensitive
printf '%s' 'acme'                | vercel env add PROCUREFLOW_TENANT preview --yes
```

The secret goes on stdin. It is not placed in the argument list. The two values of each minted secret are different, and each is at least 32 characters. `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` are minted in the command. A value of those three already in the shell is not written. A key that is already present is reported and left untouched. A second apply where every name exists mints nothing and writes nothing. `--rotate` is the only flag that adds `--force`, and it is how you replace a token or a minted secret on purpose (section 4.4). The command does not set `DEMO_PERSONA_SWITCHER`, `IDENTITY_PROVIDER`, `APP_BASE_URL`, `LOCAL_LOGIN`, `WEBHOOK_TARGET_URL`, `SOURCING_ENABLED`, or any `OIDC_*`, `SAML_*`, or `SSO_*` key, and it does not delete keys it does not write. It does not add a cron. SSO for this customer is section 3.1 of this manual and section 8.6.

### 5.3 Environment variables from the dashboard

Project → Settings → Environment Variables. Set the Production column and the Preview column from [CUSTOMER-DEPLOY-PLAN.md §3.1](CUSTOMER-DEPLOY-PLAN.md#31-per-environment-secrets). Mark the secret rows Sensitive. Leave `PROCUREFLOW_TENANT` plain. Leave `DEMO_PERSONA_SWITCHER` unset. If this customer uses SSO, add the keys from section 3.1 of this manual on the same two environments. Then Redeploy. Do not paste the production URL, token, or `SESSION_SECRET` onto Preview. Saving env does not change a deployment that is already built.

### 5.4 Deploy and redeploy

`vercel:customer --apply` lists Production deployments (`vercel ls --environment production`). If one exists, it runs `vercel redeploy <deployment-url-or-id> --yes`. If none exists, it runs `vercel deploy --prod --yes`.

It then polls `vercel inspect <that-deployment> --json` until `readyState` is `READY`. It keeps waiting only while the state is `BUILDING`, `QUEUED`, or `INITIALIZING`. The default wait is 4 minutes (`VERCEL_READY_TIMEOUT_MS`). `ERROR`, `CANCELED` (also spelled `CANCELLED` in some CLI output), and `BLOCKED` exit non-zero immediately. A timeout exits non-zero and names the last state. The command does not return, and `onboard:customer --smoke` does not start, until that deployment is Ready.

Suggested Production URL: `https://procureflow-acme.vercel.app`.

To ship code when env is already correct and this directory is already linked to that project:

```bash
vercel deploy --prod --yes
```

That uses the linked project. It does not refresh env. Wait until the dashboard shows Ready, or inspect it yourself:

```bash
vercel inspect <deployment-url-or-id> --json
```

### 5.5 Domains, Preview, and Production

| Target | What it is |
| --- | --- |
| Production | The deployment `vercel deploy --prod` / `vercel redeploy` updates. Default hostname `https://procureflow-<slug>.vercel.app`. Custom domains you attach to Production also hit this deployment. |
| Preview | Other deployment URLs. They need `SESSION_SECRET` plus their own Turso database (section 4.2.1). The production URL on Preview is not a connection. An old Preview keeps the env it was built with until you rebuild it. A Preview without `TURSO_PREVIEW_DATABASE_URL` or `TURSO_PREVIEW_AUTH_TOKEN` returns 503 and does not open local SQLite. |
| Development | `vercel dev` / env pulled for local CLI development. The customer scripts do not write this target. Use a shell or `.env` locally instead. |

Custom domains are not set by these scripts. In the dashboard: Project → Settings → Domains → add the hostname, then create the DNS records Vercel shows you. After the domain serves Production, point smoke at it:

```bash
BASE_URL=https://procure.acme.example npm run smoke
```

The `*.vercel.app` hostname keeps working. Isolation does not change because you added a domain. Do not point two customers’ domains at one project.

### 5.6 Rollback

Instant Rollback in the Vercel dashboard (open a previous Production deployment and roll back) restores **code** only. The Turso database is not reverted. Env vars are not reverted. Sessions stay valid as long as `SESSION_SECRET` is unchanged.

To undo data, restore a Turso dump you took earlier, or point this project at another database URL that still exists (`vercel:customer --apply` with that URL’s token). Destroy-and-recreate is an empty database, not a restore.

### 5.7 Logs

Build and runtime logs are on the deployment page in the Vercel dashboard. The CLIs print command output and, on failure, the CLI’s stderr. `vercel:customer` redacts the three secret values out of text it prints (it substitutes `$TURSO_DATABASE_URL` and the other names). `db:status` never prints the token.

There is no separate monitoring product in this repo. The health check is `GET /api/health` (`status`, `db` of `turso-http` or `sqlite`). `npm run smoke` is the operator check (section 6.4).

---

## 6. New customer

### 6.1 One command (preferred)

Log in to both CLIs and `vercel switch` to the right team first. Dry-run, then apply.

```bash
npm run onboard:customer -- --slug acme

npm run onboard:customer -- --slug acme --apply \
  --email admin@acme.test \
  --password 'choose-a-long-password' \
  --name "Ada Admin" \
  --smoke
```

Dry-run is the default. It prints the plan and does not call Turso, Vercel, or the database. It does not invent secrets. `--apply` and `--dry-run` together are an error.

`--apply` runs inside one process, in this order:

1. Turso: create or reuse `procureflow-acme`, mint a database token, mint or reuse `SESSION_SECRET`.
2. Vercel: create or reuse project `procureflow-acme`, link this checkout, write the separate Production and Preview secrets (section 5.2), redeploy, wait until that Production deployment is Ready.
3. Provision: `db:migrate`, then the org skeleton (on by default), then the first admin if you passed both `--email` and `--password`.
4. If you passed `--smoke`, HTTP checks against `https://procureflow-acme.vercel.app` (or `--base-url`). Smoke runs only after Ready, so it is not racing a build.

| Flag | Meaning |
| --- | --- |
| `--slug <customer>` | Required. Default database and project `procureflow-<slug>`. |
| `--db <name>` | Override the Turso database name. `onboard:customer` passes it to `vercel:customer`, which then requires the shell URL to name that database. |
| `--project <name>` | Override the Vercel project name. |
| `--apply` | Do the work. Without it, dry-run. |
| `--email` and `--password` | First admin. Both or neither. Password must be at least 8 characters. |
| `--name <display>` | First-admin display name. Optional. Default from bootstrap is `Administrator` if you omit it on the standalone CLI. |
| `--with-org` | Org skeleton. **Already the default** on this command. |
| `--no-org` | Schema and optional admin only. Departments stay empty. |
| `--smoke` | Run smoke after provision. |
| `--base-url <url>` | Smoke and the printed next-step URL. |
| `--json` | Machine-readable summary. Tokens redacted to the last 4 characters. Full Turso export lines may still appear on stdout. |
| `--help` | Help text. |

`--apply` never seeds, never sets `DEMO_PERSONA_SWITCHER`, and never destroys a database. `--seed` is refused.

If Vercel fails after Turso succeeded, the database is left in place and is not seeded. Fix the Vercel error and re-run the same `--apply`. The database, group, and preview database are reused. A re-run prints `already installed:` for each thing that is already there. It does not mint a new database token when this shell already holds one for that database, and it does not replace a Vercel env name that is already set, unless you pass `--rotate`. `SESSION_SECRET` already in the shell is reused. Save the `export` lines from the run that finishes. The command ends with an install summary (`done`, `skipped (already installed)`, or `failed`) and exits 0 when every requested step is already installed. Dry-run shows the same detection and does not write. A database that already has users or org data is not seeded.

`vercel project add` still does not connect GitHub.

### 6.2 The same steps, one command at a time

Use this when you need to repeat a single step. Copy the Turso `export` lines into the shell before the Vercel step.

```bash
npm run turso:customer -- --slug acme
npm run turso:customer -- --slug acme --apply
# paste the three export lines into this shell and the password manager

vercel login
vercel whoami
vercel switch          # only if you have more than one team

npm run vercel:customer -- --slug acme
npm run vercel:customer -- --slug acme --apply

npm run provision:customer -- --with-org \
  --name "Ada Admin" \
  --email admin@acme.test \
  --password 'choose-a-long-password'

BASE_URL=https://procureflow-acme.vercel.app npm run smoke
```

Equivalent to the provision line, if you want to see each tier:

```bash
npm run db:migrate -- --turso
npm run db:status
npm run bootstrap-org
npm run bootstrap-admin -- \
  --name "Ada Admin" \
  --email admin@acme.test \
  --password 'choose-a-long-password'
```

`provision:customer` does **not** turn on the org skeleton unless you pass `--with-org` (unlike `onboard:customer`, where the skeleton is the default). It accepts `--email`, `--password`, `--name`, `--title`, `--base-url`, `--turso` / `--require-turso`, and `--json`. It refuses `--seed`.

Hand equivalents, if you are not using the wrappers:

```bash
turso auth login && turso auth whoami
turso group list
turso group create procureflow-acme
turso db create procureflow-acme --group procureflow-acme
turso db create procureflow-acme-preview --group procureflow-acme
turso db show procureflow-acme --url
turso db tokens create procureflow-acme

vercel login && vercel whoami
vercel project add procureflow-acme
vercel link --yes --project procureflow-acme
# then the six `vercel env add` pipes in section 5.2, then:
vercel deploy --prod --yes
```

### 6.3 Empty tenant, demo seed, and the first admin

Three tiers. Do not confuse them.

| Goal | Command | Result |
| --- | --- | --- |
| Empty schema | `npm run db:migrate` | Tables exist. No departments, budgets, users, catalog, or PRs. PR submit fails closed. |
| Org skeleton | `npm run bootstrap-org` or `provision:customer -- --with-org` or `onboard:customer` (default) | Five cost centers and FY **2026** budgets. Idempotent. Does not wipe or rename. No users. |
| First admin | `npm run bootstrap-admin` or provision/onboard with `--email` and `--password` | One admin. Catalog, PRs, and invoices stay empty. |
| Demo wipe | `npm run seed` | **Destructive.** Drops application tables and reloads the fictional walkthrough. `npm run db:migrate -- --seed` is the same wipe, but it refuses **before** applying schema when `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, `TURSO_PRODUCTION_DATABASE_URL`, or `ALLOW_PREVIEW_PRODUCTION_DATABASE` is set, or when the process is production, Preview, or Vercel. That command does not take `--force`. An intentional wipe is `npm run seed -- --force`, and only when the database is not a customer database. |

Do not seed a live tenant. Seed is opt-in and there is no undo inside the app.

Org skeleton (safe to re-run):

| Code | Name | FY 2026 `total_budget` |
| --- | --- | --- |
| MKT | Marketing | `10000000` cents (€ 100.000,00) |
| ITE | IT | same |
| FAC | Facilities | same |
| HRP | HR | same |
| ADM | Finance | same |

`committed_amount` and `actual_spent` start at 0. `approver_user_id` stays unset. There is no screen to create a department or a budget. Map heads later in **Administration → Department Approvers** after the people exist.

```bash
npm run bootstrap-org
npm run bootstrap-org -- --json
npm run bootstrap-org -- --fiscal-year 2026 --budget-cents 10000000
npm run bootstrap-org -- --force-budget
```

`--force-budget` rewrites `total_budget` on existing FY rows to `--budget-cents`. It does not change committed or actual amounts. Budget queries in the app are hardcoded to fiscal year 2026, so leave the year at 2026 unless you know the code has changed.

First admin, if you did not pass `--email` to onboard:

- **CLI (primary).** `npm run bootstrap-admin -- --email … --password '…' [--name "…"] [--title "…"]`. Exit **2** if any user already exists. It will not add a second admin. It does not read `BOOTSTRAP_TOKEN`.
- **HTTP (optional).** Off unless `BOOTSTRAP_TOKEN` is set to at least 32 characters. The login page then accepts that value as the setup token and calls `POST /api/auth/bootstrap` with `X-Bootstrap-Token`. Without the env the route returns `403 bootstrap_disabled` and creates nothing. A wrong or missing token is `403 bootstrap_token_invalid`. Once any user exists the route stays **409**.

Then sign in and create everyone else under **Administration → Users** (unique email, role, department, title, approval limit, password). Deactivate with status. `DELETE` returns 405. Hand each person their own password. Do not share `ProcureFlow!demo`.

SSO does not replace this step. Just-in-time provisioning is off by default, and when it is on the new user’s role is `SSO_DEFAULT_ROLE` or the stored default (`requester`), never a role from the IdP. An empty database still needs this first admin before anyone can turn provisioning on in the UI (`PUT /api/auth/sso-settings` is admin-only). Create that admin with `npm run bootstrap-admin`. `POST /api/auth/bootstrap` is optional and fail-closed.

`npm run seed` drops application tables (including the append-only audit tables, via `DROP TABLE`, which the delete triggers do not block) and reloads the fictional walkthrough. It is demo-only. Do not run it against a customer database.

### 6.4 Smoke checklist

```bash
BASE_URL=https://procureflow-acme.vercel.app npm run smoke

# optional login after the first admin exists
npm run smoke -- --base-url https://procureflow-acme.vercel.app \
  --email admin@acme.test \
  --password 'choose-a-long-password'

npm run smoke -- --json
```

`BASE_URL` may also be `--base-url` or `--url`. No trailing path (`https://….vercel.app`, not `/login`). Exit 1 if any check fails.

| Check | Expect |
| --- | --- |
| `GET /api/health` | `status` ok, `db` is `turso-http` (or `sqlite` on a laptop) |
| `GET /api/auth/config` | HTTP 200, `auth` is `session`, `bootstrapNeeded` and `demoPersonaSwitcher` are booleans, `identityProvider` is `local`, `oidc`, or `saml`, and `ssoReady` and `localLogin` are booleans |
| `GET /api/users`, `GET /api/departments`, `GET /api/catalog` | **401** when no session cookie is sent |
| `GET /api/auth/me` | **401** when no session cookie is sent |
| `POST /api/auth/login` | Only when email and password were provided. HTTP 200 and a user |
| With that cookie: `GET /api/auth/me` | Session user matches that email |
| With that cookie: `GET /api/users` | A JSON array, no `password_hash`. Empty only when `bootstrapNeeded` is true. If `bootstrapNeeded` is false the array must not be empty |
| With that cookie: `GET /api/departments`, `GET /api/catalog` | JSON arrays (departments empty before `bootstrap-org`, five rows after; catalog empty until someone adds items) |

After a successful onboard with `--email` and `--smoke`, you should be able to open the Production URL and sign in as that admin. Confirm `DEMO_PERSONA_SWITCHER` is unset (no header persona switcher). If SSO is configured, `identityProvider` matches it and `ssoReady` is true. A false `ssoReady` with `IDENTITY_PROVIDER=oidc` or `saml` means a required IdP setting is missing or invalid (section 10).

### 6.5 Second customer

A second customer is a second database, a second Vercel project, and a new `SESSION_SECRET`. This checkout can be linked to only one Vercel project. If it is still linked to `procureflow-acme`, `vercel:customer --slug beta --apply` **stops** and does not retarget. Use another clone, or a checkout that is not linked to Acme.

```bash
npm run onboard:customer -- --slug beta --apply \
  --email admin@beta.test \
  --password 'choose-a-long-password' \
  --smoke
```

Never paste Acme’s URL or token into Beta’s project.

### 6.6 Laptop SQLite (not a Vercel customer)

```bash
unset TURSO_DATABASE_URL TURSO_AUTH_TOKEN
export PROCUREMENT_DB_PATH="$PWD/server/data/acme.db"
npm run provision:customer -- --with-org \
  --email admin@acme.test \
  --password 'choose-a-long-password'
npm start
BASE_URL=http://127.0.0.1:5000 npm run smoke
```

Do not commit `*.db`. `server/data/` is gitignored. For the fictional walkthrough only: unset Turso, `npm run seed`, and optionally `export DEMO_PERSONA_SWITCHER=1`, then `npm run dev` (API on port 5000, Vite on port 3000). Demo login after seed: `alice.chen@company.com` / `ProcureFlow!demo`.

---

## 7. Updating existing customers

There is no command that deploys every customer in one shot. One checkout’s `.vercel/project.json` names one project. The customer CLIs will not retarget a checkout that is linked to someone else.

For each customer, from a clone that is unlinked or already linked to **that** project:

1. `git pull` the release. `npm install` at the repo root if dependencies changed.
2. Export **this** customer’s `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, and `SESSION_SECRET` from the password manager.
3. Apply migrations **before** you replace Production, using the new code:

   ```bash
   npm run db:migrate -- --turso
   npm run db:status
   ```

   Migrations are additive. They do not seed. This is also how an existing database picks up `compliance_audit_events` and the append-only triggers. A failed migrate stops here, while the previous deployment is still serving.
4. Deploy that same checkout.
   - Env unchanged and the directory is already linked to this customer: `vercel deploy --prod --yes`.
   - You also need to refresh the three secrets: `npm run vercel:customer -- --slug <slug> --apply` (writes Production and Preview, redeploys, waits until Ready).
5. `BASE_URL=https://procureflow-<slug>.vercel.app npm run smoke`.
6. Do not `npm run seed`.

The first request of a new deployment also runs `applySchema`. Laptop migrate-first is still the right order, so a bad migration does not take down the live function.

Repeat from step 2 for the next slug. Do not leave the previous customer’s `TURSO_*` exported.

GitHub auto-deploy, if you connected it in the dashboard, builds from the branch you attached. You still run `db:migrate` yourself for each database. A git push does not migrate Turso.

---

## 8. Operations

### 8.1 Rotate `SESSION_SECRET`

Rotating the secret signs everyone out. They sign in again with the same password. The database is unchanged.

```bash
export TURSO_DATABASE_URL='libsql://…'     # unchanged
export TURSO_AUTH_TOKEN='…'                # unchanged, unless you are rotating it too
export SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
npm run vercel:customer -- --slug acme --apply
```

Store the new secret in the password manager. `vercel:customer --apply` replaces `SESSION_SECRET` only when you pass `--rotate`. Without `--rotate` an existing Vercel name is left untouched. `turso:customer --apply` reuses `TURSO_AUTH_TOKEN` when this shell already holds one for this database. Pass `--rotate` on that command only when you intend a new database token.

Production and Preview for one customer may share one secret. Two customers must not.

### 8.2 Rotate the Turso token

Section 4.4. Then smoke the Production URL. A 401 from Turso means the deployment is still using an org JWT or a token for a different database.

### 8.3 Add users

Only the first admin is created by the CLI. After that, sign in as an admin and use **Administration → Users**. `npm run bootstrap-admin` exits 2 once any user exists.

Set a password on create, or **Set password** later. Soft-deactivate instead of deleting. Map **Administration → Department Approvers** or PR submit fails closed for a department with no head and no `approver` in that department. Add suppliers and catalog items under **Vendors & Catalog**. Nothing in the empty tenant imports a spreadsheet for you.

### 8.4 Backups

Section 4.5. Put a Turso dump or the platform’s snapshot on your calendar per customer. This app will not do it. Test a restore on a **new** database name before you need it. Do not restore over a live customer URL until you have a second copy.

### 8.5 Monitoring and logs

- Vercel deployment page: build log and function log (section 5.7).
- `npm run smoke` against the Production URL after every deploy and every secret rotation.
- `npm run db:status` with that customer’s `TURSO_*` when the user count or table count looks wrong.
- `GET /api/health` returns `db: "turso-http"` when the function is on Turso.

There is no uptime hook, no cron, and no error tracker in the repo. A 503 HTML page titled ProcureFlow configuration means Turso env is missing or Turso rejected the token (section 10). After the first admin exists, the compliance verification report (section 8.7) is the data health check.

### 8.6 Configure SSO for this customer

Skip this section when the customer will use email and password only. Leave `IDENTITY_PROVIDER` unset.

The names and defaults are section 3.1. Full notes: [DEPLOYMENT.md §2.1](DEPLOYMENT.md#21-sso-oidc-or-saml-per-customer). Set the values on **this** project’s Production and Preview, not in the database and not on another customer’s project. Then redeploy. If the three database secrets are already exported:

```bash
npm run vercel:customer -- --slug acme --apply
```

That rewrites `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, and `SESSION_SECRET` and redeploys. It does not erase SSO keys you added in the dashboard. If you only changed SSO keys and this checkout is already linked to `procureflow-acme`:

```bash
vercel deploy --prod --yes
```

Wait until that deployment is Ready, then:

```bash
BASE_URL=https://procureflow-acme.vercel.app npm run smoke
```

`GET /api/auth/config` should show `identityProvider` of `oidc` or `saml` and `ssoReady: true`. If a required value is missing or invalid, OIDC start (`GET /api/auth/oidc/start`), the OIDC callback, SAML start (`GET /api/auth/saml/start`), and the SAML ACS (`POST /api/auth/saml/acs`) set no `pf_session`. With `Accept: application/json` the status is **503** `sso_not_configured`. A browser, when `APP_BASE_URL` is set, is sent to `/?sso_error=sso_not_configured`. An unknown `IDENTITY_PROVIDER` does the same. Password login still works unless `LOCAL_LOGIN=0`.

Register these URLs on the IdP (replace the origin with `APP_BASE_URL`):

| Protocol | Give the IdP |
| --- | --- |
| OIDC | Redirect `{APP_BASE_URL}/api/auth/oidc/callback`, unless `OIDC_REDIRECT_URI` overrides it |
| SAML | ACS `{APP_BASE_URL}/api/auth/saml/acs` (POST), unless `SAML_ACS_URL` overrides it. Metadata is `GET {APP_BASE_URL}/api/auth/saml/metadata` |

Who can sign in: an existing user matched by a stored IdP subject (`user_identities`) or by verified email. OIDC requires `email_verified`. Unknown users are rejected (`403 sso_user_unknown`) until provisioning is turned on.

Provisioning stays **off** unless you choose one of these:

- Set `SSO_PROVISIONING=1` (and optionally `SSO_DEFAULT_ROLE`) on Production and Preview, then redeploy.
- As a signed-in admin, `PUT /api/auth/sso-settings` with `{ "provisioning": true, "defaultRole": "requester" }`. `sso_provisioning` and `sso_default_role` are aliases for those two fields. A bad role, a bad flag, or aliases that disagree is rejected and does not change the row. A `role` field on the body is ignored.

`SSO_DEFAULT_ROLE` overrides the stored role when it is one of the five roles. The role never comes from an IdP claim. The first admin still comes from bootstrap. A just-in-time user has no password. `GET /api/auth/sso-settings` is admin-only.

`OIDC_CLIENT_SECRET` and `SAML_IDP_CERT` stay in this customer’s env. Do not insert them into `tenant_settings` or any other table.

### 8.7 Audit and compliance

`npm run db:migrate`, or the next process start, applies the ledger and the triggers. You do not run extra SQL.

These tables are append-only. `UPDATE` and `DELETE` abort in the database:

| Table | What it holds |
| --- | --- |
| `audit_logs` | Procurement decisions (approvals, receipts, invoices, payment runs, contracts, delegations, and the rest of the buying journey). Not hash-chained. |
| `sso_login_events` | SSO success and failure. Reports read this table in place. |
| `sso_assertion_uses` | Assertion ids already consumed. |
| `compliance_audit_events` | Local login, logout, bootstrap, user changes, SSO settings, just-in-time user create, and CSV export. Each row stores `prev_hash` (`GENESIS` on the first row, otherwise the previous `row_hash`) and a SHA-256 `row_hash`. A broken link is rejected on insert. |

`sso_requests` are single-use login state and **are** deleted when the attempt finishes. They are not evidence.

Admin and finance can open **Audit & Compliance** and call:

| Report | Path |
| --- | --- |
| Audit trail | `GET /api/compliance/audit-trail` |
| Approval and segregation | `GET /api/compliance/approval-policy` |
| Paid documents missing support | `GET /api/compliance/payment-support` |
| Verification | `GET /api/compliance/verification` |

Requester, approver, and procurement receive **403**. No cookie is **401**. What each report flags is [SYSTEM_MANUAL.md §5.13](SYSTEM_MANUAL.md#513-audit-and-compliance-reports).

**Ops health check.** Sign in as the customer admin (or a finance user) and open Verification, or `GET /api/compliance/verification` with the session cookie. A healthy result has `findings` empty. An empty `compliance_audit_events` chain is valid. `hash_chain_prev_mismatch` or `hash_chain_digest_mismatch` means that ledger was altered outside the app. Money findings mean a stored total does not match the line rows. CSV is `?format=csv` on any of those paths. The file is built first, then a `COMPLIANCE_EXPORT` row is appended, so the export shows up on the next query. There is no npm script that runs these reports.

Because the rows cannot be edited or deleted, a manual `DELETE FROM audit_logs` (or the other three tables) fails. Section 9 says what actually removes them.

### 8.8 Integrations

`npm run db:migrate`, or the next process start, creates `api_keys`, `api_key_rate_windows`, `integration_entity_links`, `integration_invoice_links`, `integration_idempotency`, and `webhook_outbox` with `CREATE TABLE IF NOT EXISTS`. You do not run extra SQL. `integration_entity_links` is not rebuilt and is not dropped. Invoice external ids are only in `integration_invoice_links`. API keys are rows in this customer’s database. The webhook URL and signing secret are environment variables on this deployment. They are not in the database, and the CLIs do not set them.

**Issue a key**

1. Sign in as the customer admin (`pf_session`, role `admin`). Finance and everyone else get **403** on these routes.
2. Open **Administration → Integrations**, or `POST /api/integrations/keys` with `{ "name": "SAP vendor sync", "scopes": ["vendors:write"], "rate_limit_per_minute": 60 }`. Optional `expires_at` is an ISO timestamp in the future.
3. The response includes `key` (`pfk_…`) once. Copy it into the password manager. `GET /api/integrations/keys` returns the prefix, scopes, expiry, last used, and rate limit. It does not return the key or the hash.
4. Revoke with **Revoke** or `POST /api/integrations/keys/:id/revoke`. Create and revoke append `API_KEY_CREATED` and `API_KEY_REVOKED` to `compliance_audit_events` under the admin’s name. The hash stays in `api_keys`. The row is not deleted.

Scopes are `vendors:write`, `catalog:write`, `export:read`, and `invoices:write`. The default limit is 60 requests in a minute. Over the limit is **429**.

**What the ERP calls**

| Call | Scope |
| --- | --- |
| `POST /api/integrations/vendors` | `vendors:write` |
| `POST /api/integrations/catalog` | `catalog:write` |
| `POST /api/integrations/invoices` | `invoices:write` |
| `GET /api/integrations/exports/invoices` | `export:read` |
| `GET /api/integrations/exports/payment-runs` | `export:read` |

Header: `Authorization: Bearer pfk_…`. A `pf_session` cookie does not authorize these routes. The key does not authorize the rest of `/api` (those still require the cookie, and a missing cookie is **401**). The key’s name is the audit actor. Do not send `user_id` or `actor_name`. That body is **400**.

Vendor and catalog bodies are keyed by `external_id`. Sending the same id again updates that row. `Idempotency-Key` replays the first success. Catalog `unit_price` is integer cents. Preferred vendor is `preferred_supplier_external_id` (upsert the vendor first).

**Inbound supplier invoice** (`invoices:write`)

`POST /api/integrations/invoices` posts a supplier invoice against an issued PO. It runs the same create as the invoice screen: 3-way match (1% price tolerance), the duplicate check, and `variance_flagged` on the exception workbench. Amounts are integer cents. `currency` must be this deployment’s currency (default `EUR`).

`external_id` is create-once (the supplier’s invoice id for that vendor). The same id and the same business payload returns **200** with `created: false` and `unchanged: true` and does not write again. A different payload is **409** `invoice_immutable`. A matched, variance, approved, paid, or rejected invoice is not updated. `Idempotency-Key` still replays the first success; the same key with a different body is **409** `idempotency_conflict`.

```json
{
  "external_id": "TSG-INV-1001",
  "invoice_number": "INV-1001",
  "po_id": 12,
  "supplier_id": 3,
  "currency": "EUR",
  "invoice_date": "2026-09-04",
  "due_date": "2026-10-04",
  "tax_amount": 0,
  "lines": [
    { "po_item_id": 44, "quantity_invoiced": 2, "unit_price": 74900 }
  ]
}
```

`po_number` may be sent instead of `po_id`. `supplier_external_id` may be sent instead of `supplier_id` after the vendor upsert. Omitted `due_date` is `invoice_date` plus 30 days. Omitted line `description` is the PO line text. A perfect match responds **201**:

```json
{
  "external_id": "TSG-INV-1001",
  "created": true,
  "unchanged": false,
  "invoice": {
    "id": 18,
    "invoice_number": "INV-1001",
    "po_id": 12,
    "status": "matched",
    "match_status": "perfect_match",
    "duplicate_status": "clear",
    "exception_queued": false,
    "currency": "EUR",
    "subtotal_cents": 149800,
    "tax_cents": 0,
    "total_cents": 149800
  }
}
```

Price or quantity outside tolerance sets `status` to `variance_flagged`, `exception_queued` to true, and the invoice shows on the existing exception workbench. A likely duplicate sets `duplicate_status` to `suspect` and still creates the invoice. Create enqueues `invoice.created` in the same transaction. It does not emit `invoice.approved`. That webhook is written when AP approves, in that same transaction, for an API invoice and a UI invoice.

| Code | HTTP | When |
| --- | --- | --- |
| `api_key_required` / `api_key_invalid` | 401 | Missing or bad key. A cookie is not a key. |
| `api_key_scope` | 403 | Key lacks `invoices:write`. |
| `rate_limited` | 429 | Over the key’s minute window. |
| `actor_rejected` | 400 | Body names a user or actor. |
| `currency_required` | 400 | `currency` is missing. |
| `currency_mismatch` | 400 | `currency` is not the deployment currency. The message does not echo the supplied value. |
| `po_required` | 400 | Neither `po_id` nor `po_number` was sent. |
| `po_not_found` | 404 | Unknown `po_id` or `po_number`, or the two name different orders. |
| `po_not_issued` | 400 | PO is `draft`, `closed`, or `cancelled`. |
| `invalid_lines` | 400 | `lines` is missing or empty. |
| `link_broken` | 409 | The linked supplier, catalog item, or invoice row is gone. |
| `vendor_required`, `vendor_not_linked` | 400 | Supplier missing, or `supplier_external_id` is not linked. |
| `vendor_mismatch` | 400 | Supplier is not the PO vendor. |
| `po_line_mismatch` | 400 | `po_item_id` is not on that PO. |
| `invalid_amount` | 400 | Not a safe integer number of cents, `unit_price` is not greater than 0, or `tax_amount` is negative. |
| `duplicate_invoice_number` | 409 | That supplier already has this invoice number. Nothing else is written. |
| `invoice_immutable` | 409 | Same `external_id`, different payload. |
| `idempotency_conflict` | 409 | Same `Idempotency-Key`, different body. |

UBL/Peppol conversion and OCR/PDF intake are not this route. OCR proposals are Sprint 7b and will call the same create function. The full field list is [SYSTEM_MANUAL.md §5.14](SYSTEM_MANUAL.md#514-integrations).

**Configure webhooks**

On that customer’s Vercel project, Production and Preview:

`vercel:customer --apply` mints a different `WEBHOOK_SIGNING_SECRET` on Production and on Preview (32-byte hex, sensitive). It does not print the value and it does not copy a shell value. Put the receiver’s `https` URL in `WEBHOOK_TARGET_URL` yourself, then redeploy. Do not commit either value. `GET /api/integrations/config` with the admin cookie returns `webhook_target_configured`, `webhook_signing_secret_configured`, and `webhook_target_host`. It does not return the secret or the URL. To replace a signing secret on purpose, run `vercel:customer --apply --rotate` or set a new 32-byte hex (`openssl rand -hex 32`) with `vercel env add WEBHOOK_SIGNING_SECRET <production|preview> --yes --sensitive --force`. Do not paste the value into the shell of a later customer command unless `PROCUREFLOW_SECRET_SLUG` equals that slug.

Events written with the business transaction: `po.issued`, `receipt.posted` (goods receipt), `invoice.created`, `invoice.approved`, `invoice_proposal.posted`, `invoice_proposal.rejected`, `payment_run.created`, `payment_run.paid`. Payloads that already carry cent amounts (`po.issued`, `invoice.created`, `invoice.approved`, `payment_run.created`, `payment_run.paid`) also include `currency` (this deployment’s code, default `EUR`). `receipt.posted` has no amount and no `currency` field. Cent field names and values are unchanged. Invoice and payment-run export JSON uses the same `currency` value (it was hardcoded `USD` before Sprint 5). The payment-run CSV adds `currency` as the last column. The invoice CSV already had that column; the value follows `CURRENCY`.

The body a receiver posts is `{ "id": "evt_<n>", "type", "created_at", "data" }`. New types:

- `invoice.created` — emitted when a supplier invoice row is inserted (screen, this JSON route, or a posted PDF proposal). `data`: `invoice_id`, `invoice_number`, `supplier_id`, `supplier_external_id`, `po_id`, `status`, `match_status`, `external_id` (null unless this route sent one), `source` (`ui` or `integration`), `total_cents`, `currency`.
- `invoice_proposal.posted` — emitted in that same transaction when a PDF proposal is posted, after `invoice.created`. `data`: `proposal_id`, `status` (`posted`), `invoice_id`, `invoice_number`, `supplier_id`, `po_id`, `extracted_currency`, `source`, `match_status`, `totals_override`, `currency`.
- `invoice_proposal.rejected` — emitted when a PDF proposal is rejected. No invoice is created. `data`: `proposal_id`, `status` (`rejected`), `reason`, `invoice_number`, `supplier_id`, `po_id`, `extracted_currency`, `source`, `currency`.

The receiver gets `X-ProcureFlow-Signature: t=<unix seconds>,v1=<hex>` where `v1` is HMAC-SHA256 of `${t}.${rawBody}` using the signing secret. Reject a timestamp more than five minutes from now. Dedupe on the JSON `id` (`evt_<n>`). A retry signs again with a new timestamp and the same id. The dispatcher, retry schedule, and drain are unchanged.

Five attempts, then status `dead`. Backoff is 30 seconds, 2 minutes, 10 minutes, then 1 hour. If the URL or secret is unset, rows stay `pending` and attempts are not burned. A long-running `npm start` sweeps every 30 seconds. On Vercel, delivery is attempted when the event is written; further tries are **Deliver pending**, **Replay**, or the next business event. Replay is `POST /api/integrations/outbox/:id/replay` (admin cookie). It resets the attempt count.

There is still no UBL/Peppol connector and no SAP/NetSuite-specific adapter. PDF proposals are the next section.

### 8.9 PDF invoice proposals

Leave `INVOICE_OCR_PROVIDER` unset and the finance inbox shows upload as disabled. `POST /api/invoice-proposals` and `POST /api/integrations/invoice-proposals` return **503** `ocr_not_configured` and store nothing.

To turn it on for this customer only:

1. Set `INVOICE_OCR_PROVIDER=gateway`.
2. Set `INVOICE_OCR_MODEL` to a gateway model id that can read a PDF. Check the current catalog (`https://ai-gateway.vercel.sh/v1/models`) and pick a vision model. Do not reuse a retired id from an old note.
3. On Vercel, OIDC covers the gateway. Off Vercel, set `AI_GATEWAY_API_KEY` for that same project. Do not copy the key onto another customer.
4. Redeploy. `vercel:customer` does not write these variables.

The PDF is stored in this customer’s Turso database (local SQLite when you are not on Turso). You do not create a Vercel Blob store. The file is served only to a signed-in finance or admin user at `GET /api/invoice-proposals/:id/pdf`. It is not a public URL.

Size limit: **4 MiB** raw. A non-PDF, including a renamed file whose bytes do not start with `%PDF-`, is **400** `not_a_pdf`. A larger file is **413** `file_too_large`. `INVOICE_PDF_MAX_BYTES` can set a smaller cap. It cannot raise the cap.

`INVOICE_PROPOSAL_SOD` defaults to enforce: the user who uploaded a PDF cannot post it, and neither can the user who created the API key used for the upload. Set `INVOICE_PROPOSAL_SOD=off` only for a single-person tenant.

The bytes are in `invoice_proposal_files`, not on the proposal row. List and detail queries do not read them. A 4 MiB upload and download against a Vercel preview and Turso was not run from this checkout; the cap is the same 4 MiB locally and in production.

Machine upload: `POST /api/integrations/invoice-proposals` with `Authorization: Bearer pfk_…`, scope `invoices:write`, `Content-Type: application/pdf`, and the raw PDF as the body. Optional `Content-Disposition` `filename*` (RFC 5987), `X-Filename`, and `Idempotency-Key`. Rate limit and idempotency match the JSON invoice route. Signed-in uploads use `INVOICE_PROPOSAL_UPLOADS_PER_MINUTE` (default 10) and count the attempt before OCR, including a failure or a call still in flight. The key’s own limit also increments before OCR. The key does not post the invoice. Rejecting writes `invoice_proposal.rejected` in that same database transaction. Posting writes `invoice_proposal.posted` in the same transaction as the invoice, which also writes `invoice.created`. `invoice.approved` is still only written when AP approves the invoice for payment. The post and reject updates match `status = 'proposed'` and return **409** `proposal_not_open` when the row already moved. The match preview runs before that lock. OCR uses `INVOICE_OCR_TIMEOUT_MS` (default 20 seconds, ceiling 24.5 seconds) and retries once after 1 second. On Vercel only those PDF posts use the 60 second function. The inbox list defaults to 50 rows (`offset`, `has_more`) and does not recompute a match preview for each row. The PDF response sends `Content-Security-Policy: frame-ancestors 'self'`. `integration_invoice_links` has an index on `invoice_id` (`CREATE INDEX IF NOT EXISTS`).

The screen workflow is [SYSTEM_MANUAL.md §5.15](SYSTEM_MANUAL.md#515-pdf-invoice-proposals).

### 8.10 Buyer RFQ drafts

Leave `SOURCING_ENABLED` unset and `/api/sourcing` returns **503** `sourcing_disabled` to a signed-in user. A request with no cookie is still **401**. The sidebar item is hidden. Requisition list and detail JSON stay as they are, and convert-to-PO is unchanged while no RFQ row exists. `/api/portal` returns the same **503** when the flag is off.

To turn RFQs on for this customer only, set `SOURCING_ENABLED=1` on **Production** and redeploy. `1`, `true`, and `yes` are on. Preview stays off until that customer runs a live RFQ. `vercel:customer` mints `PORTAL_TOKEN_SECRET` on Production and Preview (at least 32 characters, a different value on each, sensitive) and does not write `SOURCING_ENABLED`. The additive tables arrive with the next `db:migrate` or the next cold start (`CREATE TABLE IF NOT EXISTS` only; nothing is dropped).

Publishing mints one magic link per invitation. With `MAIL_PROVIDER` unset or `none`, the buyer copies each link from the publish response. It is not stored. Optional `smtp` needs `MAIL_FROM` and `MAIL_SMTP_URL`. A bad mail setting skips the send and still returns the link. A configured relay is not awaited on the publish request: the links are in the response either way, and a hung relay is cut off by the socket timeout (8 seconds unless a test overrides it). Set `TRUST_PROXY=1` only when a reverse proxy sits in front of a host that is not Vercel. Vercel sets trust itself. Without that, `X-Forwarded-For` is ignored. The supplier page is `/portal.html` (Dutch and English). Express sets the same `frame-ancestors 'none'` policy when it serves that file outside Vercel. The page does not use the buyer session. Prices stay hidden from buyers until the deadline. `APP_BASE_URL` is the prefix of the copied link.

`SOURCING_PDF_MAX_BYTES` can set a smaller cap for the buyer PDFs. It cannot raise the 4 MiB ceiling.

### 8.11 Sourcing go-live checklist (Sprint 8d)

1. **Databases.** Preview and Production use separate Turso databases (section 4.2.1). Do this first: a preview deploy must never write RFQs, bids, or mail records into the production database.
2. **Migration.** Everything is additive (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN`). Run `npm run db:migrate -- --turso` before replacing Production, or let the next cold start apply it. New in 8d: `sourcing_mail_log`, `integration_sourcing_links`, `sourcing_events.outcome_published_at`, and `approval_requests.policy_version` (existing chains stay NULL = policy version 1).
3. **Variables on Production:** `SOURCING_ENABLED=1`, `APP_BASE_URL`, `TRUST_PROXY=1`. `PORTAL_TOKEN_SECRET` and `CRON_SECRET` are already minted by `vercel:customer` (a different value on Preview). Optional: `MAIL_PROVIDER=smtp` with `MAIL_FROM` and `MAIL_SMTP_URL` (and `MAIL_REPLY_TO`), `CORS_ORIGINS`, `SOURCING_AWARD_SOD_THRESHOLD_CENTS`. The full list is in section 3.
4. **Mail.** Default is copy link: nothing is sent and the buyer copies each link at publish. With `smtp`, invitation, link-rotation, deadline, cancellation, Q&A-answer, bid-receipt and award-outcome mail is sent after the business write has committed. A failed send is recorded in `sourcing_mail_log` (kind and status only, never the text, the address, or a link) and never rolls back the write. Admins see the provider and recent failures under **Integraties**. For deliverability the customer adds SPF (and DKIM if the relay supports it) for the `MAIL_FROM` domain in DNS.
5. **Tick (optional).** Without a cron, an RFQ closes the next time anyone reads it after the deadline. `CRON_SECRET` is already minted per environment. `vercel.json` still has no `crons` entry. To close on time, add a cron yourself (not shipped): `"crons": [{ "path": "/api/sourcing/tick", "schedule": "*/15 * * * *" }]`. The tick closes due RFQs and drains the webhook outbox within a 20 second budget. It is safe to run twice or in parallel: each outbox row is claimed with a lease, so a webhook is delivered once. Without the secret it answers 401.
6. **CORS.** Only `APP_BASE_URL` and `CORS_ORIGINS` get credentialed cross-origin access. Other origins are denied and logged once by origin.
7. **Integrations.** Keys with `sourcing:read` list and read RFQs, bids after the deadline (sealed before it), and the award. Keys with `sourcing:write` create a **draft** RFQ (idempotent on `external_id`, which is scoped per key, and on `Idempotency-Key`) and add invitees by supplier external id. A key can never publish, award, cancel, or see portal links, tokens, or contact addresses. The draft belongs to the person who created the key, who must be procurement or admin.
8. **Manual checks on a Vercel preview** before the first live RFQ (they cannot be proven in unit tests): upload a 4 MiB PDF through the portal, and have several suppliers submit within the last minute before a deadline.

---

## 9. Offboarding

Dry-run is the default and does not use the network. `--apply` does not remove env or destroy the database unless `--confirm-slug` equals the normalized slug. `acme` matches. `Acme` does not.

```bash
npm run offboard:customer -- --slug acme
npm run offboard:customer -- --slug acme --apply --confirm-slug acme
```

What `--apply` does, in order:

1. If this checkout is linked to a **different** Vercel project, it stops. It does not run `vercel link`, does not change env, does not dump, and does not destroy the database.
2. If the dump path is inside this git checkout, it stops before any CLI call. No env changes and no destroy. The default directory is `$HOME/tmp`. `--dump-dir <dir>` overrides it. The file name is `<slug>-<UTC timestamp>.sql`.
3. `vercel whoami`, then `turso auth whoami`. A login failure stops before any delete. If the Vercel project is not in the current team, the command stops **before** the dump and **before** Turso destroy. `vercel switch`, then retry. If you already deleted the project by hand, dump the database yourself, then `turso db destroy procureflow-acme --yes`.
4. Removes this list. A key that is already absent counts as success. The same name is not removed from both targets when the targets differ.

   | Target | Keys |
   | --- | --- |
   | Production | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT` |
   | Preview | `TURSO_PREVIEW_DATABASE_URL`, `TURSO_PREVIEW_AUTH_TOKEN`, `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, `WEBHOOK_SIGNING_SECRET`, `PROCUREFLOW_TENANT` |

   Each removal is `vercel env rm <key> <production|preview> --yes --project procureflow-acme`. Other keys are left alone, including `IDENTITY_PROVIDER`, `APP_BASE_URL`, `LOCAL_LOGIN`, `OIDC_*`, `SAML_*`, `SSO_*`, and `DEMO_PERSONA_SWITCHER`. Remove IdP secrets from the project yourself before you delete the project, or they remain in Vercel until the project is gone. The script does not copy them into the database. If a removal fails for a reason other than “already absent”, the command stops. The dump is not taken and the database is not destroyed.
5. `turso db shell procureflow-acme .dump`. Stdout is streamed to the dump file and is not printed or held as one string. The file mode is `0600` (owner read/write only). If that command reports the database is already gone, that is success: no dump file is kept and `turso db destroy` is not run. Any other non-zero exit, an empty file, or a failure to start the command stops the command. `turso db destroy` is not run. Env keys already removed stay removed; a re-run treats an absent key as success and tries the dump again.
6. `turso db destroy procureflow-acme --yes`, only after that dump file is non-empty. If the database is already gone, that counts as success. The preview database is not destroyed.

It never seeds and never prints secret values, tokens, database URLs, or the dump.

What it does **not** remove:

- The preview database (`procureflow-<slug>-preview`). Destroying it is a later step.
- Tokens in Turso. `turso db tokens invalidate` is group-wide. Databases that already share the org’s default group stay there until a person recreates them in a group of their own. This command does not call `tokens invalidate` on that group. Deleting the env var does not revoke the token either.
- The Vercel project, its domains, and its GitHub connection. `vercel project rm` on CLI 59.26.0 has no `--yes`, so the script will not delete the project.
- Deployments and Instant Rollback history (rollback still will not bring the database back).
- Password-manager copies. Delete or rotate those yourself, including `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET`.
- A SQLite file on a laptop. Offboard only talks to Vercel and Turso.
- Individual audit rows. `UPDATE` and `DELETE` on `audit_logs`, `sso_login_events`, `sso_assertion_uses`, and `compliance_audit_events` abort. Do not plan a SQL cleanup of those tables before destroy. `turso db destroy` removes the whole database, which is how that customer’s evidence goes away. Deleting a local SQLite file does the same for a laptop database. `npm run seed` also removes them, by `DROP TABLE`, and then loads demo data — that is a wipe, not an offboard, and it is not for a customer you are keeping.

Delete the empty Vercel project in the dashboard: Settings → General → Delete Project. Do that after offboard, or accept that an empty project remains. If you delete the project first, the next offboard cannot strip env (the project is missing) and will not reach the dump or Turso destroy. In that case dump and `turso db destroy` yourself. IdP secrets that offboard left on the project are deleted with the project.

`--db` and `--project` override the names. `--dump-dir` overrides the dump directory. Help: `npm run offboard:customer -- --help`.

### Wipe data but keep the install

This is not offboarding. The Vercel project and its env remain until you push the new URL and token.

```bash
turso db destroy procureflow-acme --yes
npm run turso:customer -- --slug acme --apply
# paste the new exports
npm run vercel:customer -- --slug acme --apply
npm run provision:customer -- --with-org \
  --email admin@acme.test \
  --password 'choose-a-long-password'
```

Local SQLite wipe:

```bash
rm -f "$PROCUREMENT_DB_PATH" "$PROCUREMENT_DB_PATH"-wal "$PROCUREMENT_DB_PATH"-shm
npm run db:migrate
```

---

## 10. Troubleshooting

### Turso SQL parse error at startup

Symptom: logs contain `SQL string could not be parsed: unexpected end of input` while schema is applied.

Cause: Turso’s HTTP API parses one statement at a time. An earlier bug split `schema.sql` on every semicolon, including semicolons inside `--` comments and string literals, and sent a truncated `CREATE TABLE`. The splitter in `server/src/tursoHttp.js` (`splitSqlScript`) keeps those semicolons inside the statement.

What to do: deploy the current release (do not hand-split `schema.sql` on semicolons and paste the pieces). If a new schema edit brings the error back, a comment or string in `schema.sql` contains a semicolon and the splitter missed it. That is a code fix, not an env change. `npm run db:migrate -- --turso` on the laptop reproduces it before you redeploy.

### Vercel functions path error

Symptom: deploy fails with `unmatched-function-pattern`.

Cause: CLI 59 only accepts `vercel.json` `functions` keys for files under `api/`. A root `app.js` key is invalid.

What to do: leave the committed `vercel.json` as it is (`api/index.js` and `api/invoice-proposal-upload.js`, `includeFiles` = `server/src/schema.sql`, rewrite `/api/(.*)` → `/api`). Do not point `functions` at `server/src/app.js`.

### Missing Turso env (HTTP 503 / `TursoConfigError`)

Symptom: HTML setup page, or JSON `{ "error": "TursoConfigError" }` on `/api/*`. Smoke adds a hint to set the three variables on Production and Preview and Redeploy.

Cause: the selected pair is not both visible to **that** deployment. Production needs `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Preview needs `TURSO_PREVIEW_DATABASE_URL` and `TURSO_PREVIEW_AUTH_TOKEN`. Exactly one of that pair is `turso_credentials_partial` or `preview_db_partial`: the JSON `detail` names the missing variable and does not include the value. The server and the laptop CLIs both refuse; they will not open SQLite instead.

What to do: `npm run vercel:customer -- --slug acme --apply`, or set both variables (and `SESSION_SECRET`) on Production and Preview in the dashboard, then Redeploy. Wait until Ready. A deployment that was built before the variables existed keeps failing until it is replaced.

### Turso HTTP 401 / token rejected

Symptom: 503 whose detail says the token was rejected, and mentions `turso db tokens create`.

Cause: `TURSO_AUTH_TOKEN` is an org or platform JWT (`turso auth token`), or a token minted for a different database.

What to do: `turso db tokens create procureflow-acme`, export it, `npm run vercel:customer -- --slug acme --apply`.

### Not logged in, or the CLI is missing

Symptom: the command exits before any create or delete. Exit **127** means the binary was not on `PATH`.

What to do:

```bash
turso auth login && turso auth whoami
vercel login && vercel whoami
vercel switch
```

Install commands are in section 2. `TURSO_CLI` and `VERCEL_CLI` can point at a binary that is not on `PATH`.

### Linked to the wrong project, or the wrong team

Symptom: `--apply` says this directory is linked to another project and refuses to retarget. Or offboard says the Vercel project was not found and the database was **not** destroyed.

What to do: `vercel switch` to the team that owns `procureflow-<slug>`. Run from a checkout linked to that project, or from a checkout with no `.vercel/project.json`. Do not delete `.vercel/project.json` until you know which customer it was linked to.

### Preview URL broken, Production works

`GET /api/health` on Preview returns **503** with `code` `preview_db_unconfigured`, `preview_db_matches_production`, or `preview_db_token_matches_production` when the preview URL or token is missing, or when a visible production host or token matches the preview pair. It does not 503 only because the production URL is absent, and it does not open local SQLite. The function log contains `ProcureFlow preview database refused`. Create `procureflow-<slug>-preview` (classic libSQL: do not pass `--turso` or `--tursodb`) in the same Turso group and location as production and set the Preview variables in section 4.2.1, then rebuild the Preview. `vercel:customer --apply` still copies the production URL and token onto Preview and only redeploys Production. That copy is compared, not used as the connection. Old Previews do not pick up env edits. A Preview that was built with no Turso variables, including 7b `f94a732` and `2496b85` on a project whose Turso vars are Production-only, returned this 503 and did not touch production.

### `SESSION_SECRET` missing, or everyone is logged out after a redeploy

Customer deploys must set `SESSION_SECRET`. If you changed it, every `pf_session` cookie is invalid. That is what rotation does. Put the same secret on Production and Preview for that one project.

### Smoke fails, laptop migrate worked

- `BASE_URL` must be the origin only.
- The Production deployment you are hitting must be Ready and must have been built after the env was saved.
- `npm run db:status` with the same `TURSO_*` should show `turso-http` and the user count you expect.
- Increase `VERCEL_READY_TIMEOUT_MS` if `--apply` timed out while the dashboard still shows Building, then re-run. If the state was `ERROR` or `CANCELED`, read the build log (section 5.7) and redeploy. Do not treat a timeout as a successful onboard.

### Stale client on your laptop

`npm start` serves the first directory that contains `index.html` among `client/dist`, `public/`, and the same folders under the current working directory. If you edited React and did not rebuild, you are looking at the old bundle.

What to do: `npm run dev` for a live Vite UI (port 3000, API on 5000), or `npm run build` before `npm start`. Vercel does not use that leftover dist as the source of the UI. Its build command rebuilds `public/`. A stale UI on a customer URL means the last Production deployment did not include your commit, not a leftover local folder.

### Login fails: users exist, nobody has a password

Typical of a **legacy seed from before auth** (`users` rows, empty `user_credentials`). Login returns 401. `bootstrapNeeded` is false, so the UI will not offer Create the first admin. `bootstrap-admin` exits 2.

| Situation | Fix |
| --- | --- |
| Disposable demo database | `npm run seed` (destructive) and use `ProcureFlow!demo` |
| An admin can already sign in | Administration → Users → Set password |
| Nobody can sign in and you must keep the customer | Wipe and recreate (section 9), then migrate, `bootstrap-org`, and `bootstrap-admin`. Bootstrap will not run while any user row exists |

Do not put the demo password on a tenant you intend to keep.

### `better-sqlite3` will not load

Local SQLite needs the optional dependency `better-sqlite3`. Re-run `npm install` at the repo root on the same Node version you use to start the app. Turso mode does not need it. Vercel must not be forced onto SQLite.

### PR submit fails on a new customer

There is no cost center, or no FY 2026 budget, or no department head (and no user with role `approver` in that department). Run `npm run bootstrap-org`, create users, then map heads. Catalog and suppliers are also empty until someone adds them.

### Password rejected

The minimum length is 8 characters. The CLI and the bootstrap API both enforce that. An inactive user gets **403**, not a wrong-password **401**.

### SSO fails closed (`sso_not_configured`)

`IDENTITY_PROVIDER` is `oidc` or `saml` (or some other non-`local` value) and a required setting is missing or invalid, so `ssoReady` is false. Start and callback set no cookie. A JSON client sees **503** `sso_not_configured`. The login page may instead land on `/?sso_error=sso_not_configured` when `APP_BASE_URL` is set. Password login still works unless `LOCAL_LOGIN=0`.

What to do: compare the project env with section 3.1. `APP_BASE_URL` must be the origin only. OIDC issuer and SAML entry point must be HTTPS unless you are on a local mock (`OIDC_ALLOW_INSECURE` / `SAML_ALLOW_INSECURE`). Do not set those insecure flags on a customer project. Both SAML signature flags false is rejected. Redeploy after the env edit. `GET /api/auth/config` then shows `ssoReady: true`.

### SQL cleanup of audit rows fails

`UPDATE` or `DELETE` on `audit_logs`, `sso_login_events`, `sso_assertion_uses`, or `compliance_audit_events` aborts with an append-only error. That is expected. Destroy the database (section 9) or, for a disposable demo file only, `npm run seed` (it drops the tables). Do not disable the triggers to “fix” a report. Use the verification report (section 8.7) when a total looks wrong.

### Git push did not deploy

`vercel project add` does not connect GitHub. Either `vercel deploy --prod --yes` from a linked checkout, or connect the repo in the dashboard (section 5.1).

---

## 11. Security checklist

- [ ] Customer A and customer B have different Turso URLs, different Vercel projects, and different `SESSION_SECRET` values.
- [ ] `TURSO_AUTH_TOKEN` is a **database** token from `turso db tokens create`, not an org JWT.
- [ ] `SESSION_SECRET` is set on Production and Preview and stored only in Vercel and the password manager. It is not the dev default.
- [ ] `DEMO_PERSONA_SWITCHER` is unset on the customer project.
- [ ] `npm run seed` was not run against this database (or you accepted a full wipe).
- [ ] The first admin was created with `npm run bootstrap-admin` (or `onboard:customer` / `provision:customer` with `--email` and `--password`). `POST /api/auth/bootstrap` was used only if `BOOTSTRAP_TOKEN` was set. The password is not `ProcureFlow!demo`. `BOOTSTRAP_TOKEN` is unset unless you deliberately enabled the HTTP path.
- [ ] Business APIs require `pf_session`. You are not relying on a user id in the JSON body.
- [ ] If SSO is off, `IDENTITY_PROVIDER` is unset or `local`. If it is on, the IdP secret (`OIDC_CLIENT_SECRET` or `SAML_IDP_CERT`) is only in this project’s env, Production and Preview, and `ssoReady` is true after redeploy. `OIDC_ALLOW_INSECURE` and `SAML_ALLOW_INSECURE` are unset.
- [ ] Provisioning is still off unless this customer asked for just-in-time users. The default role is not taken from the IdP. The first admin was not created by SSO.
- [ ] API keys, if any, were copied once into the password manager. `WEBHOOK_SIGNING_SECRET` is set only on this customer’s Production and Preview, not in git and not in the database.
- [ ] `.env`, tokens, and `*.db` are not in git. `vercel.json` does not contain secrets.
- [ ] Preview and Production both have the three database variables. You redeployed after the last env edit.
- [ ] `BASE_URL=https://<this-customer>.vercel.app npm run smoke` exited 0 after that redeploy.
- [ ] Extra people were created in Administration → Users with their own passwords, or they sign in through the IdP against accounts you created.
- [ ] An admin or finance user can open **Audit & Compliance → Verification** and the findings list is empty (section 8.7). CSV export is expected to append a `COMPLIANCE_EXPORT` row.
- [ ] You have not planned a SQL `DELETE` of audit rows. Offboard destroys the database instead.
- [ ] Offboard, when you use it, is followed by deleting the password-manager copies, removing leftover IdP env vars (or deleting the Vercel project), and revoking the Turso token in Turso yourself. The script removes the section 9 list (a missing key is success), writes a dump outside the git checkout, and does not print that dump. It does not revoke the token, does not call `turso db tokens invalidate`, does not destroy the preview database, does not remove SSO env vars, and does not delete the Vercel project.
- [ ] `offboard:customer --apply` has written its dump outside this git checkout before destroy, or a manual `turso db destroy` was preceded by a dump you took. The dump file is not in git.

---

## 12. Command index

Dry-run is the default only for the customer CLIs `onboard:customer`, `turso:customer`, `vercel:customer`, and `offboard:customer`. Those four print a plan and do not call Turso, Vercel, or the database until `--apply`. `offboard:customer --apply` also requires `--confirm-slug`. `provision:customer`, `db:migrate`, `db:status`, `bootstrap-org`, `bootstrap-admin`, `smoke`, and `seed` run immediately and have no `--dry-run` flag. `--help` prints the flags.

| Command | What it does |
| --- | --- |
| `npm run onboard:customer -- --slug <slug>` | Plan. |
| `npm run onboard:customer -- --slug <slug> --apply --email … --password '…' --smoke` | Turso + Vercel project, link, env, wait for Ready, migrate, org skeleton, first admin, smoke. |
| `npm run turso:customer -- --slug <slug> --apply` | Create or reuse the database, print exports. |
| `npm run vercel:customer -- --slug <slug> --apply` | Link, set Production and Preview, redeploy, wait for Ready. |
| `npm run provision:customer -- --with-org --email … --password '…'` | Migrate, org skeleton, first admin. Never seeds. |
| `npm run db:migrate -- --turso` | Schema, including `compliance_audit_events` and the append-only triggers. `--seed` wipes. |
| `npm run db:status` | Mode, tables, user count. No secrets. |
| `npm run bootstrap-org` | Five cost centers and FY 2026 budgets. |
| `npm run bootstrap-admin -- --email … --password '…'` | First admin only. No token. Exit 2 if users exist. Optional `--name` and `--title`. `POST /api/auth/bootstrap` is optional and off unless `BOOTSTRAP_TOKEN` is set. |
| `npm run smoke` | HTTP checks. Set `BASE_URL`. Optional `--email` and `--password` together. |
| `npm run offboard:customer -- --slug <slug> --apply --confirm-slug <slug>` | Strip the section 9 env list, dump outside the git checkout, then `turso db destroy`. Does not call `tokens invalidate`. Leaves the preview database, the Vercel project, and any SSO env vars. |
| `npm run seed` | Destructive demo. Drops application tables and loads personas. Not for a live customer. |

There is no npm script for SSO settings or compliance reports. Those are environment variables (section 3.1) and `GET /api/compliance/…` for an admin or finance session (section 8.7).
