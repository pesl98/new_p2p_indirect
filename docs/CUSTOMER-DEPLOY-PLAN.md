# Customer deploy plan

Operator checklist for one Vercel project and one Turso group per customer. The running app is unchanged by the provisioning scripts. Secrets are not written in this file.

## 3.1 Per-environment secrets

`npm run vercel:customer -- --apply` writes a different secret set on Production and on Preview. It does not copy a production secret onto Preview. A key that is already present is left untouched unless `--rotate` is passed. A shell that still holds another customer's Turso URL or an unlabeled generated secret is refused before any Turso or Vercel process starts.

| Variable | Production | Preview | Vercel type |
| --- | --- | --- | --- |
| `TURSO_DATABASE_URL` | Production database (`turso db show procureflow-<slug> --url`, or the shell value when it already names that database) | Not set | Sensitive |
| `TURSO_AUTH_TOKEN` | Production database token (`turso db tokens create procureflow-<slug>`) | Not set | Sensitive |
| `TURSO_PREVIEW_DATABASE_URL` | Not set | Preview database `procureflow-<slug>-preview` | Sensitive |
| `TURSO_PREVIEW_AUTH_TOKEN` | Not set | Token for that preview database | Sensitive |
| `SESSION_SECRET` | Minted for Production. A shell value of at least 32 characters is used here only. | A different mint, at least 32 characters. Never the production value. | Sensitive |
| `PROCUREFLOW_TENANT` | The customer slug | The same slug | Plain |

`PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` are not written by the customer CLIs. Offboard still removes them, with the rows above, when they are present. `PROCUREFLOW_SECRET_SLUG` stays a shell label. It is not written to Vercel.

Checklist:

- [x] Separate Turso URL and token per environment, from that environment's database (#107 created the preview database; this command reads it).
- [x] `SESSION_SECRET` minted independently per environment, each at least 32 characters.
- [x] Secrets stored with `vercel env add --sensitive`. `PROCUREFLOW_TENANT` stays plain.
- [x] `PROCUREFLOW_TENANT=<slug>` on Production and Preview.
- [x] No overwrite of an existing name without `--rotate` (#103).
- [x] Refuse another customer's Turso credentials in the shell before spawn (#103).

## Already shipped

- [x] Offboard dumps the production database outside the git checkout before destroy, and removes the per-environment list (#105).
- [x] One Turso group `procureflow-<slug>` and databases `procureflow-<slug>` and `procureflow-<slug>-preview` in that group (#107).

## Still open

- A fleet region in `vercel.json` and a hard-coded Turso group location. No location is hard-coded.
- Session payload fields beyond the current cookie, installed-detection no-op re-run, and provision-before-deploy. Those are not this checklist.

See [DEPLOY_MANUAL.md](DEPLOY_MANUAL.md), [CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md), and [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md).
