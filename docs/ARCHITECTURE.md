# ProcureFlow architecture

Non-production **Procure-to-Pay (P2P)** demo: React client, Express API, SQLite locally (`better-sqlite3`) or Turso (libSQL **SQL-over-HTTP** `/v2/pipeline`) on Vercel. Money is integer **cents**. Discrete quantities are whole units. Metered utility and vendor-managed bulk quantities are integer milli-units (scale 1000).

**Operator/owner entry point (capabilities + new-customer deploy):** [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md).

This document describes the control model implemented in code.

**Authentication (Sprint 1, HTTP bootstrap fail-closed 2026-11-21):** email + bcrypt password per tenant database, httpOnly `pf_session` cookie, `GET/POST /api/auth/*`. Every `/api` route except `/api/health` and `/api/auth/*` requires that session and fails closed (401). `POST /api/auth/bootstrap` is still on that public prefix (an empty tenant has no session yet) but creates nothing unless `BOOTSTRAP_TOKEN` is configured and sent as `X-Bootstrap-Token`. `/api/health` does not read that variable. Approvals, buyer inbox, and AP actions use `req.user`. A body or query persona id (`approver_id`, `requester_id`, `received_by`, `actor_name`, …) that names someone else is rejected (403). Admin user CRUD and department-head assignment require `req.user.role === 'admin'`. AP money movement (approve, mark paid, exception resolve, duplicate resolve, aging, payment runs) requires `finance` or `admin`. Operator procedure: [DEPLOY_MANUAL.md](DEPLOY_MANUAL.md). Runbook: [CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md). Technical reference: [DEPLOYMENT.md](DEPLOYMENT.md). Daily program: [SPRINT-LOG.md](SPRINT-LOG.md).

**Identity provider:** `local` (default), `oidc`, or `saml`. An OIDC or SAML callback resolves the IdP subject to `users.id` and calls `signSessionToken` — the same `pf_session` cookie, no second identity header. IdP endpoints and secrets are env vars on that customer’s deployment. `tenant_settings` stores only the provisioning switch (default off) and the default role (`requester`). Unknown users are rejected unless provisioning is explicitly enabled. A role is never taken from an IdP claim. There is no `org_id` shared-row tenancy — one SQLite file or Turso DB per customer. Configure: [DEPLOYMENT.md](DEPLOYMENT.md).

**Demo walkthrough:** `npm run seed` (destructive) loads eight personas. Every one signs in with password `ProcureFlow!demo` (example: `elena.rostova@company.com`). `DEMO_PERSONA_SWITCHER=1` shows a header dropdown that **re-logins** with that seed password. It does not swap a client-only persona. Default customer deploy leaves the flag unset.

## Authentication & admin users

Passwords live in `user_credentials` (bcrypt hash, never plaintext, never in API JSON). `users.status` is `active` | `inactive` (soft-deactivate, same pattern as suppliers/catalog). `users.session_version` (integer, default 1) is copied into `pf_session` as `sv`. Each authenticated request compares it. A mismatch or an inactive user is **401** and the cookie is cleared. Password change, admin password reset, deactivation, and role change increment it. `POST /api/auth/password` sets a fresh cookie for the tab that changed the password. An inactive password login is the same **401** `Invalid email or password` as a wrong password (bcrypt still runs). OIDC and SAML do not mint a session for an inactive user. `DELETE /api/users/:id` is **405**.

| Resource | Notes |
| --- | --- |
| `POST /api/auth/login` | `{ email, password }` → httpOnly cookie. Inactive and wrong password are both 401 with the same message. |
| `POST /api/auth/logout` | Clears cookie |
| `GET /api/auth/me` | Session user or 401. Revoked and inactive sessions clear the cookie. |
| `POST /api/auth/password` | Signed-in user. `{ current_password, new_password }` bumps `session_version` and sets a fresh cookie. |
| `POST /api/auth/bootstrap` | Optional first admin on an **empty** tenant. Public (no session) but fail-closed: `403 bootstrap_disabled` without `BOOTSTRAP_TOKEN` (≥ 32 characters), `403 bootstrap_token_invalid` if the `X-Bootstrap-Token` header does not match, **409** once any user exists. Operator path: `npm run bootstrap-admin` (no token). |
| `POST /api/users` etc. | Require logged-in `role=admin`. Create/edit name, unique email, role (existing CHECK), department_id, title, approval_limit cents, optional password. |

Empty customer DB → `npm run db:migrate` (`applySchema`) → optional `npm run bootstrap-org` (five cost centers + FY budgets; not seed) → bootstrap admin + password → `npm run smoke` → login → admin creates more users. Demo `npm run seed` still creates Alice/Bob/… with the README demo password (destructive, opt-in).

Existing Turso/SQLite DBs get `ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'`, `ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1`, plus `CREATE TABLE IF NOT EXISTS user_credentials` in `db.js` (`migrateUsersAuth`). Each statement runs only when the column or table is missing, so a second migrate leaves an already-bumped version alone. ALTER cannot attach CHECK; new DBs get the CHECK from `schema.sql`. Cookies without `sv` count as version 1, so existing sessions stay valid until the next bump.

`login_rate_windows` is created the same way: `CREATE TABLE IF NOT EXISTS` in `schema.sql`, and `migrateLoginRateWindows` inside `applySchema`, so `npm run db:migrate` adds it on an existing customer database. It holds the sign-in rate windows (client address, and address plus a hash of the normalised email). A successful password login clears that email’s rows. If the table is missing at runtime the process logs once and uses an in-memory limiter instead of refusing login. See the system manual.

The UI **Users** nav sits next to Department Approvers and is shown only for `role=admin`.

## Lifecycle

```
Draft PR → Submit → Sequential approvals → (budget commit on final approve)
        → Convert to PO(s) (one issued PO per resolved supplier)
        → Optional PO change order / revision (qty, unit price, delivery notes)
        → Goods: GRN          ──┐
        → Services: SES accept ─┴→ Vendor invoice → dual match
        → Exception workbench (hard failures only; optional return_to_buyer → Buyer Inbox → AP disposition; optional short-pay)
        → Duplicate suspects (likely-duplicate soft hold) → AP approve → AP Aging payables queue → Payment run (batch ACH) / Mark paid
        (parallel) Contracts hub → 1-click renewal PR (active/expiring_soon only; sets source_contract_id) → sequential approvals
        New PR create/submit auto-proposes a matching contract when confident; approver allows or refuses use
```

| Stage | What happens |
| --- | --- |
| Requisition | Lines stored as qty × unit price in cents. Numbered `PR-YYYY-NNN`. Optional durable `source_contract_id` (proposed until the first approver allows or refuses). |
| Approval | Role-based chain; only the current `pending` step can decide. Later steps stay `waiting`. If `contract_use_status = proposed`, the first approve must send `allow_contract_use`. |
| Budget commit | On **final PR approve** only: `budgets.committed_amount += PR total`. Not on PO issue. |
| Purchase order | Copy of approved PR lines, including `line_type`. Numbered `PO-YYYY-NNN`. Multi-supplier PRs issue **one PO per resolved supplier**. |
| Change order | Formal revision of an issued / partially received / received PO. Numbered `CO-YYYY-NNN` (MAX-suffix). Apply-on-confirm. Qty cannot drop below received (goods), accepted (services), or invoiced. Recalculates line and PO totals in integer cents. Linked-PR POs move `budgets.committed_amount` by the delta (floor 0); `actual_spent` is untouched. |
| Goods receipt | Goods lines only. Increments `po_items.quantity_received`. Over-receipt is blocked unless `allow_over_receipt: true`. Numbered `GRN-YYYY-NNN`. Service lines are rejected (use SES). |
| Service entry sheet | Service lines only. Draft → submitted → accepted/rejected. Accept increments `po_items.quantity_accepted`. Over-acceptance is blocked unless `allow_over_acceptance: true`. Numbered `SES-YYYY-NNN`. |
| Invoice | Unique per `(supplier_id, invoice_number)`. Dual match: goods 3-way vs GRN; services SES-backed vs accepted SES. Likely-duplicate detection runs in the same create transaction (separate AP control). |
| Exception workbench | Hard match failures (`variance_flagged`) require a structured AP disposition before approve/pay. `return_to_buyer` parks the invoice in the requester **Buyer Inbox**. `short_pay` is an optional AP disposition that rewrites payable below billed. |
| Duplicate suspects | Soft hold when another non-rejected invoice for the same supplier has the same billed cents and an invoice date within ±7 UTC calendar days, **or** the same `po_id` and billed cents. Invoice is created; Approve / mark-paid refuse until AP confirms unique or confirms duplicate (voids the new invoice). |
| AP approve | Relieves committed, increases `actual_spent` by **payable** cents (`payable_total_cents` when set, else billed `total_amount`). Refuses unresolved hard exceptions, open duplicate suspects, confirmed duplicates, and rejected invoices. |
| AP Aging | Inbox of invoices already `approved_for_payment`, bucketed by `due_date` vs today (UTC calendar date). Mark paid reuses the existing endpoint. Open suspects are excluded from the optional ready-to-approve chip. |
| Payment run | Numbered `PAY-YYYY-NNN` proposal of approved invoices. Execute marks every line paid in one transaction via the same mark-paid write (shared ACH reference + `PAID` audit). Does not post budget actuals again. |
| Contract renewal | `contracts` / `contract_items` (ACV and line prices in integer cents, `CNT-YYYY-NNN`). Dynamic status from UTC dates. 1-click renewal copies lines onto a `PR-YYYY-NNN`, sets `source_contract_id`, and calls `insertApprovalChain`. Only `active` / `expiring_soon`. |

## Money (integer cents)

SQLite columns (`unit_price`, `total_amount`, budget fields, invoice totals, match `price_variance`, user `approval_limit`, contract `annual_value_cents`) store **integer cents** of the deployment currency. EUR and USD both use two decimal places, so the scale does not change when `CURRENCY` changes, and stored amounts are not converted. The API returns cents. Display uses `formatMoney` in `shared/currency.js` (locale `nl-NL`) from `client/src/money.js` and `server/src/money.js`. The default currency is EUR (`€ 1.295,00`).

Do not mix a float major-unit amount with cents in the same field. Line totals are `qty * unit_price_cents` with integer arithmetic.

Approval thresholds (`server/src/money.js`):

- `APPROVAL_TIER2_CENTS` = 100000 (€ 1.000,00)
- `APPROVAL_TIER3_CENTS` = 1000000 (€ 10.000,00)

## Sequential approvals

Policy lives in `server/src/approvalPolicy.js`. Step 1 is the **mapped department head** (`departments.approver_user_id`); if that column is NULL, the engine falls back to the first user with `role=approver` in the PR’s department. Later steps are still resolved by role, not hardcoded user ids:

| PR total | Chain |
| --- | --- |
| ≤ € 1.000,00 | Department head (`departments.approver_user_id`, else `role=approver` in the PR’s department) |
| > € 1.000,00 and ≤ € 10.000,00 | Dept Head, then Strategic Sourcing (`role=procurement`) |
| > € 10.000,00 | Dept Head, then Procurement, then Finance (`role=finance`) or CFO (`role=admin`) if no finance user exists |

Steps are sequential, not parallel:

- Step 1 is inserted `pending`; later steps are `waiting`.
- `POST /api/approvals/:id/decide` requires `approver_id` matching the current pending row **or an active delegate covering now** for that mapped approver (403 otherwise). Waiting steps cannot be decided (400). Stored `approval_requests.approver_id` is not rewritten when a delegation is created.
- Approving a non-final step promotes the next `waiting` row to `pending`.
- Rejecting a step sets remaining `waiting`/`pending` rows to `skipped` and the PR to `rejected`. No budget movement.

Waiting steps do not appear in the approver inbox (list defaults to `status=pending`). When the current pending step’s mapped approver has an **active** delegation covering now, the **delegate** also sees that row (and may decide it).

## PR → contract auto-assignment

World-class P2P (Coupa/Ariba-style) proposes a contract when the buying document matches an active agreement, then lets the **approver** confirm use. ProcureFlow does **not** silently force a contract onto a PR.

`purchase_requisitions.source_contract_id` is a nullable integer pointing at `contracts.id`. It is **not** a SQLite FOREIGN KEY (`contracts` is created after `purchase_requisitions`, same pattern as `departments.approver_user_id`). `contract_use_status`:

| Status | Meaning |
| --- | --- |
| `none` | No contract linked yet. Submit of a draft in this state **may still auto-match**. |
| `skipped` | Requester explicitly opted out (create “None — ad-hoc”, `skip_contract_match`, or draft clear). Submit **must not rematch**. |
| `proposed` | Auto-match, explicit pick, or 1-click renewal. Approver has not decided yet. |
| `allowed` | Approver allowed use of that contract. FK kept. |
| `refused` | Approver refused contract use. FK is **kept for audit**; the PR continues as ad-hoc. |

Existing Turso/SQLite DBs get `ALTER TABLE purchase_requisitions ADD COLUMN source_contract_id` and `contract_use_status TEXT NOT NULL DEFAULT 'none'` in `db.js` (`migratePurchaseRequisitionContractLink`). ALTER cannot attach CHECK, so DBs created from the first contract-link release (CHECK `none|proposed|allowed|refused`) are rebuilt to allow `skipped`. Child rows are kept: the rebuild turns foreign keys off for that script only.

### Matching (“contract available”)

`server/src/contractAssignment.js` runs after PR lines exist (create, and submit of a draft that is still `none`). Fail-soft: a matcher exception never blocks PR create — the row stays `none`. A `skipped` draft is left unchanged on submit unless the body sends a new `source_contract_id` or `skip_contract_match`.

Eligible contracts have computed status `active` or `expiring_soon` (same UTC date rules as renew). Line supplier is `estimated_supplier_id`, else catalog `preferred_supplier_id`. Majority supplier is by **line count** (ties → lower supplier id).

Score:

| Signal | Points |
| --- | --- |
| Contract supplier appears on any line | +100 |
| That supplier is the majority vendor | +20 |
| `contracts.category` overlaps a line category | +40 |
| `contract_items.catalog_item_id` overlaps a line catalog item | +50 |

**Confident enough to assign** (else leave `none`):

- any supplier match, or
- catalog-item overlap, or
- a **unique** category match (exactly one eligible contract in the PR’s categories)

Category-only with **multiple** candidates is treated as ambiguous → unassigned. When several confident candidates exist, pick the **top score**, then nearest `end_date`, then highest `annual_value_cents` (integer), then lowest id. The top candidate is stored as `proposed` — the approver is the ambiguity resolver. Documented choice: we do **not** leave unassigned when a single best confident match exists.

Create/submit body:

- omit `source_contract_id` → auto-match (unless the draft is already `skipped`)
- `source_contract_id: N` → fail-closed if missing / not assignable
- `skip_contract_match: true` → force `skipped` (clears an existing draft link and records `CONTRACT_CLEARED`)

Draft override: `PATCH /api/requisitions/:id/contract` with `source_contract_id` (null to clear → `skipped`). Draft only.

PO `source_contract_id` is **out of scope** (not trivial without a new PO column and convert-time rules). The durable PR FK is the control.

### Approver gate

On `POST /api/approvals/:id/decide` with `decision: approved`, if `contract_use_status` is still `proposed`:

- `allow_contract_use: true` → `allowed`, audit `CONTRACT_USE_ALLOWED`
- `allow_contract_use: false` → `refused`, audit `CONTRACT_USE_REFUSED`. The **PR is still approved** as ad-hoc (remaining sequential steps / budget commit unchanged).
- omitted → HTTP 400 (no silent allow)

Rejecting the PR does **not** require a contract-use choice. Later steps after allow/refuse do not re-prompt. Delegates may decide contract use the same as the mapped approver.

Audit (requisition `audit_logs`, persona name): `CONTRACT_PROPOSED`, `CONTRACT_USE_ALLOWED`, `CONTRACT_USE_REFUSED`, `CONTRACT_CLEARED`. Document trail surfaces those rows when present — it does not invent them.

`insertApprovalChain` is unchanged. Integer cents (PR totals, contract ACV) are untouched.

Demo: **PR-2026-010** (Alice, 1 × Figma seat € 540,00, Marketing) is seeded `proposed` against **CNT-2026-001**. Bob (or Priya via the seeded OOO delegation) allows or refuses. Creating a new Figma catalog PR also auto-links. Existing walkthrough PRs stay `none` so short-pay, buyer inbox, AP aging, duplicates, delegation (**PR-2026-003**), CO, and 1-click renew stay intact. Open-renewal uniqueness still requires justification matching `/renewal/i` plus `CNT-` / `source_contract_id` — an ordinary auto-linked Figma seat does not block renew.

## Approval delegation (out-of-office)

World-class P2P does not stall a sequential chain when the mapped department head is away. ProcureFlow’s substitute approver is an **active window** on `approval_delegations`, resolved at list/decide time.

| Field | Role |
| --- | --- |
| `delegator_user_id` | Mapped / step owner whose inbox is covered |
| `delegate_user_id` | Substitute who may see and decide the current pending step |
| `starts_at` / `ends_at` | Optional ISO timestamps (NULL = open). Date-only `YYYY-MM-DD` is stored as start/end of that UTC day. |
| `active` | `1` while live; soft-revoke sets `0` + `revoked_at` (no hard delete) |
| `reason` | Optional coverage note |

Resolution (`server/src/delegationsService.js`, used by `listApprovalInbox` / `decideApprovalStep`):

1. Direct only — no transitive chains (Priya’s own delegate does not inherit Bob’s items).
2. Covering now: `active = 1` AND (`starts_at` IS NULL OR `starts_at` ≤ now) AND (`ends_at` IS NULL OR `ends_at` ≥ now).
3. Inbox: pending steps assigned to the viewer **or** pending steps whose `approver_id` has a covering delegation to the viewer. Waiting steps stay hidden.
4. Decide: mapped `approver_id` **or** that covering delegate. Sequential promotion/skip is unchanged.

Fail-closed: cannot delegate to self; both users must exist; revoke only when active. Creating or revoking requires a session. A non-admin may only open or revoke a window where they are the delegator; an admin may manage any pair. `created_by` / `actor_name` are the signed-in user. The UI shows **Delegations** for approval-capable personas + Elena.

Audit: `DELEGATION_CREATED` / `DELEGATION_REVOKED` on `entity_type=approval_delegation`. A decide by a delegate appends `Delegated from {name} (id=…, delegation_id=…)` to the existing `STEP_APPROVED` / `APPROVED` / `REJECTED` requisition audit row.

Seed: **Bob Martinez → Priya Nair**, active window covering now. **PR-2026-003** stays pending on Bob so Priya’s inbox demonstrates the loop.

## Multi-supplier PO split

`purchase_orders.supplier_id` is one vendor per PO. An approved requisition whose lines resolve to different suppliers is converted into **N issued POs**, not a single blended order.

`POST /api/purchase-orders/from-requisition` (`server/src/purchaseOrdersService.js`):

1. Load PR lines with catalog `preferred_supplier_id`.
2. Resolve each line’s supplier, in order:
   - explicit convert-time `supplier_mappings` (`[{ requisition_item_id, supplier_id }]` or `{ [itemId]: supplierId }`)
   - `requisition_items.estimated_supplier_id`
   - catalog `preferred_supplier_id` when the line is catalog-linked
3. **Fail closed (HTTP 400)** if any line has no resolvable supplier. Header-level `supplier_id` is **not** a silent default (the previous path used `first line || 1` and invented a vendor).
4. Group lines by resolved supplier. Single-supplier PRs still create exactly one PO.
5. In one transaction: allocate each `PO-YYYY-NNN` via existing MAX-suffix numbering, write per-PO totals in integer cents, copy lines with `requisition_item_id` preserved, share `requisition_id`, then mark the PR `converted_to_po`.
6. Audit: each PO is `ISSUED`; the PR gets `CONVERTED_TO_PO` (one supplier) or `SPLIT_CONVERTED_TO_PO` (N suppliers, listing PO numbers and vendor names). Convert-time remaps that differ from the default vendor are appended to that PR audit row.
7. Response is `{ purchase_orders: [...], split, message }` — a list, not a single `poId`.

PR detail returns `purchase_orders` (array). `purchase_order` remains the first linked PO for older clients.

Demo seed: **PR-2026-001** is the complete goods document-trail happy path (`PR → approvals → PO-2026-001 → GRN-2026-001 → INV-WED-9042 → AP paid`). **PR-2026-002** is a single-supplier approved convert; **PR-2026-006** is an approved TechSupply + WorkSpace split for Carol to convert — after convert the trail shows two PO branches. Existing SES/GRN demo POs (`PO-2026-003`, `PO-2026-004`, etc.) are unchanged. **PR-2026-005** is the service path (`PO-2026-003 → SES-2026-001 → INV-AAD-5501`).

The convert UI (`client/src/components/ConvertRequisitionModal.jsx`) is the Coupa/Ariba-style vendor assignment step. From an approved PR (Requisitions **Convert to PO**, or Purchase Orders **Convert Approved PR**), each line shows its resolved default supplier and a picker to override it. Confirm posts the existing `POST /api/purchase-orders/from-requisition` body including `supplier_mappings` — there is no second convert path. The response list of issued POs is shown in the same modal. Clearing a line’s supplier fails closed in the UI with the same missing-supplier rule as the API. Single-supplier PRs keep the default vendor and convert in one confirm. Ad-hoc PR lines still default to a supplier on create (`estimated_supplier_id || 1`); convert itself does not invent one.

PR detail items include `resolved_supplier_id` / `resolved_supplier_name` (same resolution order, before convert-time mappings) so the UI and API share one default. When a picker remaps a line, the PR `CONVERTED_TO_PO` / `SPLIT_CONVERTED_TO_PO` audit row records the remap.

## Budget commitment control

Remaining budget (cents):

```
remaining = total_budget − committed_amount − actual_spent
```

Enforced **only on the final approval step**, immediately before commit:

- If `remaining < PR.total_amount`, the decide API returns **400** and does not approve or commit.
- Optional `override_budget: true` force-commits and writes a `BUDGET_OVERRIDE` audit row (demo / finance exception path).
- Intermediate steps may still be approved when remaining is insufficient; the fail-closed check runs at commit time.

When AP approves an invoice for payment, committed is reduced (floored at 0) and `actual_spent` increases by the **payable** amount (`invoices.payable_total_cents` when set by short-pay; otherwise billed `total_amount`).

A **PO change order** that changes the PO total also moves `committed_amount` by that integer-cent delta when the PO is linked to a PR/department (increase commits more; decrease releases, floored at 0). Change orders never write `actual_spent`.

Demo fiscal year is hardcoded to **2026**.

## PO change orders / revisions

World-class P2P does not silently edit an issued PO. ProcureFlow’s change order is a numbered revision (`po_change_orders` + `po_change_order_items`) applied in one transaction.

`POST /api/purchase-orders/:id/change-orders` (`server/src/changeOrdersService.js`) — create + apply (status `applied`). Demo-open like the rest of the API (no JWT).

| Field | Role |
| --- | --- |
| `co_number` | `CO-YYYY-NNN` via existing MAX-suffix numbering (`docNumbers.js` kind `co`) |
| `revision` | 1-based per PO; header `purchase_orders.revision` / `change_order_count` bump on apply |
| `reason` / `actor_name` | Required. Persona name; still client-only demo auth |
| `lines` | Existing `po_item_id` only. Optional new `quantity` (whole units) and/or `unit_price` (integer cents). Omitted fields stay unchanged. Adding catalog lines is out of scope. |
| `delivery_notes` | Optional. Replaces `purchase_orders.notes` when sent |
| `confirm_increase` | Required (`true`) when the **net PO total increases by more than** `CHANGE_ORDER_INCREASE_CONFIRM_CENTS` (= `APPROVAL_TIER2_CENTS` = € 1.000,00). This is an explicit confirm flag, not a second approval chain. |

Fail-closed (HTTP 400):

- PO status not in `issued` / `acknowledged` / `partially_received` / `received` (closed, cancelled, and draft cannot be amended)
- Missing `reason` or `actor_name`
- Empty change set (no qty/price delta and no delivery-notes change)
- New qty below goods `quantity_received`, service `quantity_accepted`, or `quantity_invoiced`
- Non-integer qty or non-integer-cent `unit_price`
- Unknown `po_item_id` (cannot add new lines)
- Net increase above the € 1.000,00 confirm threshold without `confirm_increase: true`

Apply (one transaction): rewrite listed `po_items` qty/price and line totals (`qty * unit_price` integer cents), recompute PO `total_amount`, refresh fulfillment status, move department `committed_amount` by the delta when `requisition_id` links a department, write `audit_logs` action `CHANGE_ORDER_APPLIED` on `entity_type=purchase_order`.

`GET /api/purchase-orders/:id/change-orders` returns history. PO detail includes `change_orders`.

UI: Purchase Orders detail **Change order** (Carol / procurement primary; any demo persona can submit). Modal shows received/accepted/invoiced floors, editable qty and unit price in major units (converted with `toCents`), required reason, before/after totals.

Demo seed: **PR-2026-008 → PO-2026-007** has applied **CO-2026-001** (Blueair 3 × € 890,00 → 3 × € 850,00; FAC committed released € 120,00). Live walkthrough: amend issued **PO-2026-004** (2 Figma seats, no SES/invoice). Do not amend PO-2026-001 / INV-WED-9042, PO-2026-002 / INV-TSG-11029, or PO-2026-006 / INV-TSG-22041.

## Line type (goods vs service)

Catalog, requisition, and PO lines store `line_type` (`goods` | `service`). Default is derived from category:

| `service` | `goods` |
| --- | --- |
| Consulting & Professional Services | IT Hardware |
| Software & Cloud | Office Supplies |
| Marketing & Events | Facilities & MRO |
| Travel & Subscriptions | anything else |

An explicit `line_type` on create wins over category. The stored type is what GRN, SES, and match use — they do not re-derive at control time.

Service lines may also store `service_basis` (`lump_sum` | `hours` | `days`). Goods lines store NULL (a basis sent on a goods line is dropped). Omitted basis on a service keeps legacy unit quantity, such as software seats. Lump sum quantity is a whole number of fixed-fee occurrences; hours and days are whole time units. `unit_price` is the fee or rate in integer cents. Line total remains `quantity × unit_price`. Acceptance is an SES (`decided_by`, `decided_at`, `quantity_accepted`); match uses that accepted quantity and does not consult GRN. Existing customer databases gain a nullable `service_basis` column; NULL leaves current lines unchanged.

## Master data (suppliers & catalog)

Suppliers and catalog items are **edit + soft-deactivate**, not hard-delete. Historical PR / PO / invoice / GRN / SES lines keep their FKs (no `ON DELETE CASCADE` on those tables).

| Resource | Update | Status | Delete |
| --- | --- | --- | --- |
| Supplier | `PATCH /api/suppliers/:id` (name, contact, email, phone, address, payment_terms, status). `code` is **immutable**. | `active` \| `inactive` \| `under_review` (also `PATCH /api/suppliers/:id/status`) | **405** — deactivate instead |
| Catalog item | `PATCH /api/catalog/:id` (sku, name, description, category, unit, unit_price cents, preferred_supplier_id, lead_time_days, image_url, line_type, service_basis, status) | `active` \| `inactive` (also `PATCH /api/catalog/:id/status`) | **405** — deactivate instead |

List filters:

- `GET /api/suppliers` returns all (admin / Vendors view), active first. Pickers pass `?status=active`.
- `GET /api/catalog` defaults to **active** so requisition browse hides inactive items. Admin passes `?status=all` (or `include_inactive=1`).

Referential policy (fail-closed on new assignment, allow deactivate):

- Deactivating a supplier that is still preferred on active catalog items **succeeds**, with a `warnings[]` note. Historical documents are untouched.
- Creating or changing a catalog `preferred_supplier_id` to an inactive / under_review vendor is **400**. Editing other fields may keep the existing (now inactive) preferred supplier.
- New requisition lines cannot use an inactive catalog item or an inactive `estimated_supplier_id`.
- Convert-to-PO cannot issue a new PO to an inactive supplier — remap the line first.

Unique `suppliers.code` / `catalog_items.sku` conflicts return **409**. Existing DBs without `catalog_items.status` get `ALTER TABLE … ADD COLUMN status TEXT NOT NULL DEFAULT 'active'` in `db.js` (Turso/SQLite). Master-data field edits are not written to `audit_logs` (that table is for P2P lifecycle events, not vendor/catalog CRUD).

The Vendors & Catalog UI (Carol / procurement persona; same client-only demo auth as the rest of the app) has edit modals and Deactivate / Reactivate with confirm.

## Department heads (org admin)

Step-1 approval is an **org mapping**, not “whoever happens to have `role=approver` in that department.”

`departments.approver_user_id` is a nullable integer pointing at `users.id`. It is **not** a SQLite FOREIGN KEY: `departments` is created before `users` (`users.department_id` references `departments`). The admin API checks that the user exists. Existing DBs get `ALTER TABLE departments ADD COLUMN approver_user_id INTEGER` plus a one-time backfill from the first `role=approver` user in that department (`server/src/db.js`, Turso/SQLite).

Resolution in `resolveDepartmentApprover`:

1. If `approver_user_id` is set, use that user (any role).
2. Else the first `users` row with `role=approver` AND `department_id` matching the PR (legacy).
3. Else HTTP 400: assign a head in Org Admin.

Procurement and finance threshold steps are unchanged.

| Resource | Method |
| --- | --- |
| List departments + current head | `GET /api/departments` (also `GET /api/users/departments`) |
| Eligible picker users | `GET /api/departments/eligible-approvers` (`role` in approver / admin / finance / procurement) |
| Set or clear mapping | `PUT /api/departments/:id/approver` or `PATCH /api/departments/:id` with `{ approver_user_id, actor_name? }` |

`approver_user_id: null` clears the mapping (legacy role lookup). Any existing user id is accepted, including requesters; the picker lists approval-capable roles. Same as supplier/catalog master-data: **no JWT / `actor_role` gate** — APIs are demo-open. The UI is shown only for the Elena (`role=admin`) persona.

Assignment changes write `audit_logs` (`entity_type=department`, `APPROVER_ASSIGNED` / `APPROVER_CLEARED`). Existing approval chains on submitted PRs are not rewritten.

Seed maps every cost center: Marketing → Bob Martinez, IT → Priya Nair, Facilities → James Okonkwo, HR → Sofia Berg, Finance & Admin → Elena Rostova (David remains the finance threshold step so ADM PRs over € 10.000,00 do not assign Elena twice).

## Receiving (GRN) over-receipt

Default: a receipt is **400** if any line’s `quantity_received` would make cumulative received **greater than ordered**.

Exception: body includes `allow_over_receipt: true`. The GRN is stored, PO qty received is incremented (including the overage), and an `OVER_RECEIPT_OVERRIDE` audit log is written.

Partial receipts at or below remaining ordered qty are allowed. Over-receipt is an exception path, not silent.

GRN is goods-only. Posting a service line on a GRN returns **400**. Posting a consignment draw-down line (`receipt_basis = consignment`) also returns **400**. Posting a utility or bulk payable (`settlement_kind` `utility` or `bulk`) also returns **400**.

## Consignment stock

Supplier-owned inventory at the buyer site, tracked on `consignment_balances` (supplier, catalog goods item, free-text `location_label`, quantity on hand, agreed unit price in cents). There is no location master.

- **Receive** (`POST /api/consignment/receipts`, `CSN-YYYY-NNN`) increases on-hand only. No PO, no GRN, no invoice, and `quantity_received` is not touched.
- **Issue** (`POST /api/consignment/issues`, `CSI-YYYY-NNN`) decreases on-hand and creates a PO with `order_source = consignment`. The line stores `receipt_basis = consignment` and `quantity_consumed`. `quantity_received` stays 0. PO fulfillment treats the line as received because it was drawn. AP invoices that PO; match uses `quantity_consumed`.
- Owned stock shown beside consignment is cumulative GRN quantity. The two balances are not added together.

Demo: **CSN-2026-001** (12 sanitizer stands) → **CSI-2026-001** / **PO-2026-015** (4 drawn) → **INV-FCJ-4402**. **CSN-2026-002** is 20 cases of copy paper still on hand.

Discrete consignment is whole catalog units and a free-text `location_label`. It does not store measured volume, weight, or a container/silo.

## Metered utilities

Ongoing water, electricity, and gas supply lives on `utility_arrangements` (`UTA-YYYY-NNN`: supplier, type, meter, unit of measure, cents per 1.000 of that unit). `POST /api/utilities/consumptions` (`UCN-YYYY-NNN`) records a reading difference or a billed quantity and opens a payable. `settlement_kind = utility`. `quantity` and `quantity_consumed` are milli-units (`quantity_scale = 1000`). `quantity_received` stays 0. No GRN. Match uses `quantity_consumed`.

`order_source` stays `standard` and `receipt_basis` stays `grn`. Those checks are only `standard|consignment` and `grn|consignment`. The measured path is `settlement_kind`, so discrete consignment queries are unchanged.

Demo: **UTA-2026-001** / **UCN-2026-001** / **PO-2026-016** / **INV-MGU-0901** (842.500 kWh). **UTA-2026-003** gas is uninvoiced (**PO-2026-017**). **UTA-2026-002** water has no reading.

## Vendor-managed bulk

`bulk_containers` (`BVL-YYYY-NNN`) is a container or silo: catalog goods item, capacity, unit of measure, and current level, all in milli-units. It is not `consignment_balances.location_label`.

- **Fill** (`POST /api/bulk-vessels/fills`, `BFL-YYYY-NNN`) increases level only. No PO and no GRN.
- **Draw** (`POST /api/bulk-vessels/draws`, `BDR-YYYY-NNN`) decreases level and opens a payable with `settlement_kind = bulk`, `quantity_consumed` set, `quantity_received` 0. Match uses that quantity. No GRN.

Demo: **BVL-2026-001** LN2 silo → **BFL-2026-001** (3200.000 kg) → **BDR-2026-001** / **PO-2026-018** (450.250 kg) → **INV-NIG-1801**. **BVL-2026-002** argon tube bank is filled and not drawn.

## Service entry sheets (SES)

SES is the receipt for service PO lines (consulting, SaaS, marketing). Statuses: `draft` → `submitted` → `accepted` | `rejected`.

- Create records claimed qty/amount (amount = qty × PO unit price, integer cents). Qty is **not** applied to the PO until accept.
- Accept increments `po_items.quantity_accepted` and refreshes PO fulfillment (service lines use accepted qty; goods lines still use GRN received qty).
- Default: accept is **400** if any line’s cumulative accepted qty would exceed ordered.
- Exception: body includes `allow_over_acceptance: true`. The SES is accepted, PO qty accepted is incremented (including the overage), and an `OVER_ACCEPTANCE_OVERRIDE` audit log is written.
- Rejecting a submitted SES does not change PO quantities.

SES is service-only. Posting a goods line on an SES returns **400**.

## Dual invoice match (goods 3-way / services SES-backed)

`server/src/match.js` compares integer cents and integer qty. Match runs **before** `po_items.quantity_invoiced` is incremented so prior cumulative invoiced qty is intact. The claimed invoiced qty is still persisted afterward for audit, even on fail.

Receipt basis is per line:

- **Goods:** physically received (`quantity_received` from GRNs). Unchanged when `receipt_basis` is `grn` (the default).
- **Consignment draw-down:** `quantity_consumed`. Physical GRN is not consulted.
- **Utility and bulk:** `quantity_consumed` in milli-units. Physical GRN is not consulted. Invoice quantity is the measured amount (up to 3 decimal places), stored as milli-units.
- **Services:** SES-accepted (`quantity_accepted`). Physical GRN is not required and is not consulted.

Quantity fail if:

- prior invoiced + this claim **>** that line’s receipt basis, or
- prior invoiced + this claim **>** ordered qty

A mixed PO can have both kinds of lines. Overall invoice `match_status` aggregates line results (a single failing service line flags the invoice even if goods lines pass).

Price:

- Exact cent equality → perfect (for that line)
- Non-zero difference within 1% of PO unit price (`Math.round(poUnitPriceCents / 100)`) → tolerated warning
- Larger difference → price variance fail

Overall invoice `match_status`: `perfect_match` | `tolerated_match` | `quantity_variance` | `price_variance` | `total_variance`.

## Invoice exception workbench

World-class P2P treats match exceptions as an AP control point, not a free-text note on Approve for Payment. ProcureFlow’s workbench is that queue.

**Hard queue (default `GET /api/invoice-exceptions?queue=open`):** invoices with status `variance_flagged` — i.e. overall `quantity_variance`, `price_variance`, or `total_variance`. These cannot be approved or marked paid until resolved.

**`tolerated_match` is not in the queue.** Those invoices already have status `matched` (soft 1% price warning). They proceed to AP approve without a disposition. Warnings remain on the match matrix. This matches Coupa/Ariba “soft hold vs hard exception”: only failing matches block STP.

Queue filters: `open` (default), `resolved` (terminal dispositions only), `all` (open plus any invoice that has a disposition row).

Structured dispositions (`POST /api/invoice-exceptions/:id/resolve`) require `reason` and `actor_name` (persona name; still client-only demo auth). Integer cents throughout. Written to `invoice_exception_dispositions` and `audit_logs`:

| Disposition | Invoice status | Approve / pay |
| --- | --- | --- |
| `accept_variance` | `matched` (block cleared). `match_status` stays the engine result. Records `accepted_total_cents` = billed invoice total and `accepted_match_status`. | Approve may proceed at the billed total. No second override path. |
| `short_pay` | `matched` (block cleared). `match_status` stays the engine result (not a rematch). Requires `payable_total_cents` (integer ≥ 0 and **strictly less than** billed `total_amount`). Equal billed → use `accept_variance`; greater than billed is never allowed. Sets `invoices.payable_total_cents`; **does not** rewrite `invoices.total_amount`. Disposition stores `accepted_total_cents` = payable and `billed_total_cents` = billed. Audit `EXCEPTION_SHORT_PAY` records billed ¢, payable ¢, and delta (billed − payable). | Approve may proceed. Budget movement and mark-paid use **payable** cents. UI shows “Billed … → Pay …” with `formatMoney`. |
| `reject_invoice` | `rejected` (terminal). | Approve and mark-paid refuse. |
| `return_to_buyer` | Stays `variance_flagged`. Parks the invoice in the requester **Buyer Inbox**. Audit `EXCEPTION_RETURN_TO_BUYER`. | Still blocked. Buyer may respond; AP may later accept, short-pay, or reject. Not listed under `resolved`. |

`approveInvoicePayment` / `markInvoicePaid` fail closed:

- `variance_flagged` → 400 (unresolved exception)
- `rejected` → 400 (permanent)
- mark-paid also requires status `approved_for_payment` (cannot skip approve)

The previous free-text `override_reason` on approve is a note only and does **not** unlock a hard exception.

### Buyer Inbox

Coupa/Ariba-style requester exception queue for invoices AP parked with `return_to_buyer`. It is **not** a free-form override on Approve for Payment.

**Open queue (`GET /api/invoice-exceptions/buyer-inbox`):** invoices with status `variance_flagged` whose **latest** disposition is `return_to_buyer`. After the buyer responds, latest becomes `buyer_response` and the row leaves this queue (it stays on the AP open workbench).

Persona scoping is the same client-only demo pattern as approvals (`approver_id`) and requisitions (`requester_id`). When `requester_id` is passed, the list is limited to invoices whose linked PR `requester_id` matches **or** whose PR `department_id` matches that user’s department. `department_id` alone scopes to that cost center. Unscoped (no ids) returns the full park queue — the API is demo-open; the UI passes Alice’s id. Invoices whose PO has no PR do not appear in a scoped list.

**Buyer respond (`POST /api/invoice-exceptions/:id/buyer-respond`)** requires `reason` and `actor_name`. Fail-closed unless the invoice is currently `variance_flagged` **and** latest disposition is `return_to_buyer`. Writes `buyer_response` on `invoice_exception_dispositions` (billed cents recorded; invoice status unchanged) and `audit_logs` action `EXCEPTION_BUYER_RESPONDED`. AP can then accept / short-pay / reject as usual.

The Exception Workbench detail shows the buyer note in disposition history (and a “ready for AP” banner when latest is `buyer_response`). Sidebar **Buyer Inbox** is visible for requester personas (Alice).

Demo: **INV-TSG-22041** (`PO-2026-006` / **PR-2026-007**, Alice, quantity variance, billed € 297,00) is seeded already returned to buyer. **INV-TSG-11029** stays the open short-pay practice invoice (no return). Walkthrough: Alice Buyer Inbox → respond on INV-TSG-22041 → David Exception Workbench sees the note and accept / short-pay / reject. To practice the AP return itself: David can Return to buyer on any other open hard exception (do not use INV-TSG-11029 if you still need it for short-pay).

Detail (`GET /api/invoice-exceptions/:id` and `GET /api/invoices/:id`) includes `match_results`, GRN/SES receipt basis already used by match, prior dispositions (including `buyer_response`), and `payable_total_cents` when a short-pay was recorded (`NULL` means pay billed). Document trail timeline includes exception audit actions (`EXCEPTION_ACCEPT_VARIANCE`, `EXCEPTION_SHORT_PAY`, `EXCEPTION_REJECT_INVOICE`, `EXCEPTION_RETURN_TO_BUYER`, `EXCEPTION_BUYER_RESPONDED`) when present — it does not invent them.

Demo: **INV-TSG-11029** (`PO-2026-002`, total variance) is open for David/Elena — short-pay practice at e.g. € 1.498,00 (2 GRN × € 749,00 PO). **INV-TSG-22041** is the buyer-inbox park. **INV-FCJ-7701** is an already-accepted price variance (`accepted_total_cents` = 29800). **INV-WED-9042** / PR-2026-001 remains the paid happy path.

How to test short-pay: resolve INV-TSG-11029 (or a test invoice) with `short_pay` and `payable_total_cents` strictly below billed. Invoice `total_amount` stays the billed claim; `payable_total_cents` is set. Approve posts **payable** to `actual_spent` (and relieves committed by the same payable cents) when the invoice has a linked PR/department. Mark-paid uses the same payable amount.

## Duplicate invoice detection

World-class AP does not only reject exact invoice-number reuse. ProcureFlow also soft-holds *likely* duplicates at create time. This is a **separate AP control** from dual match — `server/src/match.js` still runs as today.

**Hard uniqueness (unchanged):** `UNIQUE(supplier_id, invoice_number)` still fails create with HTTP 400.

**Likely duplicate (soft hold)** when another **non-rejected** invoice exists for the same `supplier_id` (self excluded) with:

| Rule | Match |
| --- | --- |
| Same billed amount + near date | `total_amount` equal (integer cents) **and** `invoice_date` within **±7 UTC calendar days** (inclusive) |
| Same PO + same billed amount | same `po_id` **and** same `total_amount` (different invoice number is allowed; dates may be far apart) |

Both rules may fire on one candidate (`match_rule = both`). Candidates include `pending_match` / `matched` / `variance_flagged` / `approved_for_payment` / `paid`. `rejected` invoices are ignored. Payable short-pay cents are **not** used — billed `total_amount` only.

On hit, create **still succeeds**. The new invoice is flagged `duplicate_status = suspect`, rows are written to `invoice_duplicate_flags` (candidate link + rule + billed cents + dates), and `audit_logs` records `DUPLICATE_SUSPECTED`. Approve for Payment and mark-paid refuse until AP disposes.

`invoices.duplicate_status`: `clear` | `suspect` | `confirmed_unique` | `confirmed_duplicate`. Existing invoices default `clear`.

`POST /api/invoice-duplicates/:id/resolve` (demo-open, required `reason` + `actor_name`):

| Disposition | Effect |
| --- | --- |
| `confirm_unique` | `duplicate_status → confirmed_unique`. Block cleared. Audit `DUPLICATE_CLEARED`. Approve may proceed if the invoice is `matched` and any hard exception is resolved. |
| `confirm_duplicate` | Coupa-style void: `duplicate_status → confirmed_duplicate` **and** `status → rejected`. The candidate (original) is unchanged. Audit `DUPLICATE_CONFIRMED`. Approve and pay stay blocked. |

Queue: `GET /api/invoice-duplicates?queue=open|resolved|all` (default `open` = `suspect`). Detail compares this invoice vs candidate(s). UI sidebar **Duplicate Suspects** for finance + admin (David / Elena). Badge on Invoices & Matching when suspect.

This is not OCR intake, not fuzzy invoice-number typo matching, and not a bank-file / remittance-portal engine.

Demo: **INV-TSG-6610** (paid € 99,00 on PO-2026-011) is the candidate. **INV-TSG-6611** (matched € 99,00 on PO-2026-012, date within ±7 UTC days) is the open suspect. Do not reuse INV-WED-9042 / INV-TSG-11029 / INV-TSG-22041 / INV-FCJ-8810 / INV-WED-3308 / INV-TSG-5508 / INV-WED-4419 / INV-FCJ-9920 for this walkthrough.

## AP payment aging / payables queue

World-class P2P gives AP an aging inbox after Approve for Payment — not only a flat invoice list. ProcureFlow’s queue is `GET /api/ap-aging` (alias `GET /api/payment-queue`).

**Pay queue (default `bucket=all`):** invoices with status `approved_for_payment` only. Matched-but-not-approved invoices are a separate optional `ready_to_approve` section/filter. Hard exceptions (`variance_flagged`) stay on the Exception Workbench.

Aging buckets are derived in application code from `due_date` vs **today as a UTC calendar date** (`YYYY-MM-DD`; time-of-day is ignored):

| Bucket | Rule |
| --- | --- |
| `overdue` | `due_date` is before today |
| `due_soon` | today ≤ `due_date` ≤ today + N days (query `days`, default **7**, inclusive) |
| `later` | `due_date` is after that window |

Query params: `bucket=overdue|due_soon|later|all|paid|ready_to_approve` (default `all` = open payable), `days=7`. `bucket=paid` returns paid invoices with the same due-date context (optional). Invalid `bucket` / `days` is HTTP 400.

Each row includes invoice_number, supplier, po_number, invoice_date, due_date, billed `total_amount` / `billed_total_cents`, nullable `payable_total_cents` (short-pay), `effective_payable_cents`, status, match_status, `days_past_due` / `days_until_due`, `aging_bucket`, and linked PR requester (`pr_number`, `requester_name`) when the PO has a requisition.

**Mark paid** is `POST /api/invoices/:id/mark-paid` — the same service as Invoices & Matching (`markInvoicePaid`). There is no second payment engine. Fail-closed is unchanged: must be `approved_for_payment`; rejected / `variance_flagged` / not-yet-approved refuse. When `payable_total_cents` is set, the paid amount and `PAID` audit use payable cents. `payment_reference` and `payer_name` (or `actor_name`) stay optional with the same defaults as today; the aging UI sends both.

Document trail is unchanged: mark-paid already appears via invoice `audit_logs` action `PAID`. This feature does not invent trail events.

UI: sidebar **AP Aging** for finance + admin (David / Elena). Chips for Overdue / Due soon / Later plus optional Ready to approve and Recently paid. Click-through to invoice detail and Document trail. Demo-open API (no JWT), same as the rest of the app.

Demo seed (due dates computed at seed time so buckets stay correct on re-seed):

- **INV-FCJ-8810** (`PO-2026-008`) — overdue, short-paid € 220,00 → € 210,00, then approved. Mark-paid walkthrough target.
- **INV-WED-3308** (`PO-2026-009` / **PR-2026-009**, Sofia Berg / HRP) — due soon, perfect match, approved € 116,00.
- **INV-TSG-5508** (`PO-2026-010`) — later, perfect match, approved € 399,00.
- Unchanged: **INV-WED-9042** paid happy path; **INV-TSG-11029** open short-pay; **INV-TSG-22041** buyer-inbox park; **INV-AAD-5501** / **INV-FCJ-7701** remain `matched` (ready-to-approve chip). **INV-WED-4419** / **INV-FCJ-9920** are on draft **PAY-2026-001**.

## AP payment run / payment proposal

World-class AP closes the payables loop with a **payment proposal**: select approved invoices, create a numbered batch, execute once, and every selected invoice becomes paid with a shared ACH reference. ProcureFlow’s engine is `GET/POST /api/payment-runs` (`server/src/paymentRunsService.js`). Demo-open like AP Aging (no JWT).

**Create draft (`POST /api/payment-runs`)** requires `invoice_ids[]` and `actor_name`. Fail-closed unless every invoice is `approved_for_payment`, not an open duplicate suspect / confirmed duplicate, and not already on another **draft or executed** run. Empty selection is HTTP 400. Lines snapshot billed `total_amount` and payable cents (`payable_total_cents` when set by short-pay). Header totals are integer-cent sums. Numbered `PAY-YYYY-NNN` via MAX-suffix (`docNumbers.js` kind `pay`). Audit `PAYMENT_RUN_CREATED` on `entity_type=payment_run`.

**Execute (`POST /api/payment-runs/:id/execute`)** requires `payment_date` (UTC `YYYY-MM-DD`) and `payment_reference`. One database transaction:

1. Re-read every line; refuse if any invoice left `approved_for_payment` (or is now a duplicate hold)
2. Call the **same** `applyInvoicePaid` write used by `POST /api/invoices/:id/mark-paid` (status `paid`, shared ACH ref, `PAID` audit)
3. Write invoice `PAYMENT_RUN_EXECUTED` (document trail surfaces this **only** when that audit row exists)
4. Set the run `executed`

Budget `actual_spent` already moved at Approve for Payment. Execute must **not** post actuals again.

**Cancel** is draft-only (fail-closed if already executed). Cancelling frees the invoices for a new run. Re-execute is refused.

Eligible picker: `GET /api/payment-runs/eligible-invoices`. UI: sidebar **Payment Runs** for finance + admin (David / Elena). AP Aging can pass selected approved invoices into the create modal. Single mark-paid on Aging / Invoices is unchanged.

Demo seed: draft **PAY-2026-001** = **INV-WED-4419** (€ 72,00 / PO-2026-013) + **INV-FCJ-9920** (€ 145,00 / PO-2026-014). Leave **INV-FCJ-8810** as the AP Aging single mark-paid walkthrough.

## Contract renewal hub

Non-production SaaS / vendor agreements live on `contracts` + `contract_items` (integer-cent ACV and line prices). Status is computed at read time from UTC calendar dates:

| Stored / computed | Rule |
| --- | --- |
| `cancelled` | Honors the stored cancelled flag |
| `expired` | `end_date` is before today (UTC `YYYY-MM-DD`) |
| `expiring_soon` | days until `end_date` ≤ `notice_period_days` |
| `active` | otherwise |

`POST /api/contracts/:id/renew-pr` fail-closed:

- Contract must be `active` or `expiring_soon` (expired / cancelled → 400)
- `supplier_id` and `department_id` must exist
- ACV / line prices must be non-negative integer cents (`requireIntegerCents`)
- A second open renewal PR (`draft` / `pending_approval` / `approved`) for the same `CNT-YYYY-NNN` is refused
- Inserts `purchase_requisitions` + copied `requisition_items` with durable `source_contract_id` (status `proposed`), then **`insertApprovalChain`** (same sequential pending/waiting policy as a normal submit)
- Audit: requisition `CONTRACT_PROPOSED` + `SUBMITTED` and contract `RENEWAL_PR_CREATED` with the persona name (not a invented “Contract Manager”)

Numbered `CNT-YYYY-NNN` via the same MAX-suffix allocator. Existing Turso DBs get the tables from `schema.sql` `CREATE TABLE IF NOT EXISTS` plus `migrateContracts` in `applySchema` (no wipe).

Seed: **CNT-2026-001** Figma (10 × € 540,00) is the expiring-soon 1-click walkthrough. Do not use that generated PR to replace INV-TSG-11029 / 22041 / 6610 / 6611 or the AP aging trio.

## Sourcing (RFQ)

Off unless `SOURCING_ENABLED` is `1`, `true`, or `yes`. A signed-in call then gets **503** `sourcing_disabled`. No cookie is still **401**, because session auth runs before the buyer router. The sidebar item is hidden. Requisition JSON does not gain a sourcing field, and convert-to-PO is unchanged while no RFQ row exists.

`/api/sourcing` is `procurement`, `admin`, and `finance`. Finance is read-only (**403** `read_only`). Draft edits are the owner or an admin. Routes include draft create and update, `POST /events/:id/publish`, `POST /events/:id/deadline`, `POST /events/:id/cancel`, invitation rotate and revoke, `GET /events/:id/comparison`, questions, and bid-file download. `DELETE /events/:id` is **405**.

`/api/portal` is mounted before the global CORS middleware. It ignores `pf_session` and authenticates `Authorization: Bearer pfi_…`. The plaintext token is not stored; the row holds SHA-256. Responses are `no-store`, `no-referrer`, `nosniff`, and `DENY`, with no `Access-Control-Allow-Origin`. The supplier UI is `portal.html` (NL and EN), not a tab of the buyer app.

The schema block is appended to `schema.sql` with `CREATE TABLE IF NOT EXISTS` only. Money is integer cents. Numbers are `RFQ-YYYY-NNN` (`docNumbers` kind `rfq`). The status graph lives in `sourcingStatus.js` and fails closed. This release moves `draft` → `published`, `published` → `closed` at the deadline (lazy, idempotent), and `draft` or `published` → `cancelled`. Award stays later. An open event (any status except `cancelled`) blocks `POST /api/purchase-orders/from-requisition` with **409** `requisition_in_sourcing`. That guard reads the row, so it still holds if the flag is later turned off. While the flag is on, `GET /api/requisitions/:id` adds `sourcing_event` when that row exists.

Buyer and bid PDFs use the invoice magic-byte and 4 MiB checks (`SOURCING_PDF_MAX_BYTES`). Bytes are in `sourcing_file_blobs` and are not selected by list or detail. Bid prices, bid lines, and bid files are readable by the buyer only through `sourcingBidReadModel.js`, and only once `now >= deadline_at` and the event was not cancelled before that deadline. The portal reads the caller's own bid. `sourcing_bid.submitted` carries no amounts.

## Document numbers

`PR-` / `PO-` / `GRN-` / `SES-` / `CSN-` / `CSI-` / `CO-` / `CNT-` / `PAY-` / `RFQ-` numbers use **MAX of the numeric suffix** for the current year (`server/src/docNumbers.js`), allocated inside the create transaction. This avoids `COUNT(*)+1` collisions after deletes or seed gaps. Columns `pr_number`, `po_number`, `grn_number`, `ses_number`, `receipt_number`, `issue_number`, `co_number`, `contract_number`, `run_number`, and `event_number` are UNIQUE.

Invoice numbers are unique per supplier: `UNIQUE(supplier_id, invoice_number)`. The same number from two vendors is allowed.

## Document trail

`GET /api/document-trail` builds a chronological buying-journey view from existing FKs and `audit_logs`. It does **not** invent events.

Lookup (first match wins): `requisition_id`, `pr_number`, `po_id`, `po_number`, or `q` (exact PR / PO / invoice number). Looking up a split child PO still returns the parent PR and **all** sibling POs. `GET /api/document-trail/search?q=` is the typeahead list.

Response includes:

- PR header + status (cents, ISO timestamps)
- Sequential approval steps (who / when / decision)
- Linked PO(s) — one branch per supplier
- GRNs and SES rows (or `not_started` / `not_applicable` on the branch)
- Invoices with `match_status`
- AP approve / paid rows taken only from invoice `audit_logs` (`APPROVED_PAYMENT`, `APPROVED_FOR_PAYMENT`, `PAID`)
- Exception dispositions, when present, from the same invoice `audit_logs` (`EXCEPTION_ACCEPT_VARIANCE`, `EXCEPTION_SHORT_PAY`, `EXCEPTION_REJECT_INVOICE`, `EXCEPTION_RETURN_TO_BUYER`, `EXCEPTION_BUYER_RESPONDED`)
- Duplicate-suspect events, when present, from the same invoice `audit_logs` (`DUPLICATE_SUSPECTED`, `DUPLICATE_CLEARED`, `DUPLICATE_CONFIRMED`) — the trail does not invent them
- Payment-run execute, when present, from the same invoice `audit_logs` (`PAYMENT_RUN_EXECUTED`) — the trail does not invent a batch payment if no audit row exists
- PO change orders, when present, from purchase-order `audit_logs` (`CHANGE_ORDER_APPLIED`) — the trail does not invent a revision if no audit row exists
- Contract assignment events, when present, from requisition `audit_logs` (`CONTRACT_PROPOSED`, `CONTRACT_USE_ALLOWED`, `CONTRACT_USE_REFUSED`, `CONTRACT_CLEARED`) — the trail does not invent them

The Document trail sidebar screen opens this payload as a stage strip + vertical timeline, with click-through to the existing PR / PO / GRN / SES / invoice tabs.

Demo: open **PR-2026-001** for the completed goods chain. Convert **PR-2026-006** to see two PO branches. Open **PR-2026-008** / **PO-2026-007** for a PO with an applied change order on the timeline.

## How to run, seed, and test

Prerequisites: Node 18+, npm 9+.

```bash
# Install (from repo root and both packages)
npm install
cd server && npm install && cd ../client && npm install && cd ..

# Schema only (empty customer DB; SQLite locally, Turso when TURSO_* are set)
npm run db:migrate
npm run db:status
# First admin (empty tenant only; CLI, no token): npm run bootstrap-admin -- --email … --password …
# Optional HTTP: BOOTSTRAP_TOKEN (≥ 32 chars) + header X-Bootstrap-Token. Unset disables POST /api/auth/bootstrap.
# Org skeleton (cost centers + FY budgets; not seed): npm run bootstrap-org
# Wrapper: npm run provision:customer -- --with-org --email … --password …
# Turso DB + exports: npm run turso:customer -- --slug <customer> [--apply]
# Vercel env + redeploy: npm run vercel:customer -- --slug <customer> [--apply]
# Verify a running app: npm run smoke   (BASE_URL=https://<customer>.vercel.app npm run smoke)

# Seed sample data (destructive wipe — demo only)
npm run seed
# or: node server/src/seed.js
# or: npm run db:migrate -- --seed
# Demo login: alice.chen@company.com / ProcureFlow!demo
# Optional header switcher: DEMO_PERSONA_SWITCHER=1
# Customer: SESSION_SECRET=… and first-admin bootstrap — see docs/CUSTOMER_ONBOARDING.md

# Unit tests (node --test) — SQLite in-memory plus Turso HTTP mocks
npm test

# Dev: API :5000 + Vite :3000
npm run dev

# Production-style: Express serves client/dist if present
npm start
```

Tests cover money/match, sequential approvals, approval delegation (create/revoke, self-delegate rejected, inbox visibility for the delegate, decide by delegate, decide by non-delegate/non-owner 403, expired/inactive/future windows ignored, sequential waiting steps unchanged, stored `approver_id` not rewritten, `DELEGATION_*` and delegated-from audit), department-head mapping (mapping wins over role=approver; unmapped depts without a head fail closed; org-admin GET/PUT and audit; applySchema backfill of `approver_user_id`), **session auth** (bootstrap first admin on empty tenant, login/logout/me cookie, bad password 401, inactive login the same 401 as a wrong password, HMAC tamper/expiry, `session_version` rejection after password change / admin reset / deactivation / role change, self-service password change keeps the current cookie), **admin user CRUD** (create/edit/set password/soft-deactivate, unique email 409, DELETE 405, mutating routes 401/403 without session admin, cannot deactivate last admin or self, integer-cent approval_limit), budget fail/override, GRN over-receipt reject/override, SES numbering and over-acceptance reject/override, service SES-backed match pass/fail (including mixed POs), goods 3-way still working, document-number uniqueness, invoice-number uniqueness, multi-supplier PO split (single-supplier still one PO; N POs with correct lines/totals; missing supplier fail-closed; convert-time `supplier_mappings` remap/collapse; PR status only converts after success; inactive supplier convert fail-closed), supplier/catalog master-data PATCH and deactivate (unique sku/code 409, DELETE 405, inactive catalog list filter, inactive preferred-supplier assignment blocked), the document trail (complete goods chain shape, multi-PO branches, lookups by PR/PO/invoice, empty later stages, no invented events, change-order audit when present, payment-run execute only when `PAYMENT_RUN_EXECUTED` exists), PO change orders (qty/price apply in integer cents; reject reduce below received/accepted/invoiced; budget committed delta floored at 0 and actual_spent untouched; empty/invalid payloads; closed PO rejected; increase confirm threshold; `CHANGE_ORDER_APPLIED` audit; GET/POST HTTP; document trail surfaces the event only when the audit row exists), the invoice exception workbench (open queue excludes tolerated/perfect matches; accept unlocks approve; short-pay rewrites payable below billed and approve posts payable to actual_spent; reject blocks approve/pay; return-to-buyer stays open; buyer inbox lists only `return_to_buyer` parks, respond requires reason, wrong status 400, `EXCEPTION_BUYER_RESPONDED` audit, AP can still accept/short-pay/reject after the buyer note, requester/department scoping; audit rows; integer cents), AP payment aging (UTC bucket classification including due-today and inclusive 7-day window; payable cents on rows; empty buckets; matched/paid/hard-exception seed numbers stay off the default pay queue; fail-closed mark-paid still requires `approved_for_payment`; mark-paid from the aging path writes the same `PAID` audit; GET `/api/ap-aging` HTTP), duplicate invoice detection (same supplier + billed cents + ±7 UTC calendar-day window inclusive, including the 8th-day miss; same PO + same amount with a different invoice number; rejected candidates excluded; self excluded; integer-cent miss; create still succeeds and flags `suspect`; approve/mark-paid refuse while suspect; `confirm_unique` unlocks approve; `confirm_duplicate` rejects/voids the new invoice; `DUPLICATE_SUSPECTED` / `DUPLICATE_CLEARED` / `DUPLICATE_CONFIRMED` audit rows; document trail surfaces those actions only when the audit row exists; GET `/api/invoice-duplicates` HTTP), AP payment runs (create draft from approved invoices; reject empty/unapproved/duplicate-suspect/already-on-run selections; execute marks all paid with a shared ACH reference via the same mark-paid write; budget actuals once at approve not again at execute; short-pay payable cents snapshotted; cancel draft frees invoices; refuse cancel/re-execute after execute; execute refuses if a line left approved and rolls back; integer cents / UTC payment date; PAY MAX-suffix numbering; document trail surfaces `PAYMENT_RUN_EXECUTED` only when the audit row exists; GET/POST `/api/payment-runs` HTTP), the contract renewal hub (CNT MAX-suffix numbering; integer-cent ACV/line prices with float/negative reject; supplier/department required; renew only active/expiring_soon; copied lines + `insertApprovalChain` sequential pending/waiting; second open renewal PR refused; applySchema `CREATE TABLE IF NOT EXISTS` on existing DBs; renewal writes `source_contract_id` + `proposed`), and PR → contract auto-assignment (supplier+category+catalog scoring; no-match leaves null; expired excluded; ambiguous category-only unassigned; Figma seats pick Figma over Slack; create auto-sets proposed; skip leaves skipped; approve without `allow_contract_use` is 400; allow keeps FK; refuse keeps FK and still approves the PR; reject does not require a contract decision; inbox snapshot; `CONTRACT_*` audit; integer cents untouched; applySchema ALTER plus skipped CHECK rebuild on existing `purchase_requisitions`, plus `users.status` ALTER and `user_credentials` CREATE TABLE IF NOT EXISTS).

## Known demo limits (out of scope)

- **Auth is a per-tenant session on the whole P2P API.** Unauthenticated calls are 401. Body persona ids cannot choose the actor. Role gates: admin for user CRUD and department-head assignment; finance or admin for AP actions; the signed-in user for approvals and the buyer inbox. Finer separation of duties (for example procurement-only catalog edits) is not a separate matrix. Optional OIDC/SAML mints the same cookie; it is not a second tenancy model. The header persona switcher is gated by `DEMO_PERSONA_SWITCHER=1` (off by default) and re-authenticates with the seed password. Customer isolation is **database-per-tenant** ([docs/CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md), [docs/DEPLOYMENT.md](DEPLOYMENT.md)), not `org_id` row tenancy.
- Delegation is **direct only** (no chains / no “delegate of a delegate”). Parallel / AND approval steps are out of scope. Calendar sync and recurring OOO rules are out of scope.
- SES acceptance is quantity-based (whole units); amount stored is qty × PO unit price in cents, not a free-form T&M amount match.
- Fiscal year 2026 is fixed in queries.
- Short-pay rewrites header payable cents only (no line-level debit memo or supplier portal credit). Buyer Inbox is the requester queue for `return_to_buyer`; it does not unlock Approve for Payment.
- `tolerated_match` invoices are not hard-queued; AP can still approve them from Invoices & Matching without a workbench disposition.
- Change orders amend **existing PO lines only** (no new catalog lines, no supplier swap, no blanket/contract PO). Apply-on-confirm — there is no second sequential approval chain. Increases above € 1.000,00 require `confirm_increase: true` only. A change-order increase does not re-run the remaining-budget fail-closed check used on final PR approve.
- AP Aging is a **queue + due-date classification**. The due-soon window defaults to **7 UTC calendar days** (inclusive of today). Due dates are compared as UTC `YYYY-MM-DD` only. Single mark-paid remains available on the queue.
- Payment runs ship as a **draft proposal + one-shot execute** (`PAY-YYYY-NNN`, shared ACH reference, same mark-paid write). Still out of scope: bank NACHA/ACH file export, early-pay discount calendar, supplier remittance portal, and foreign exchange. One deployment has one currency (`CURRENCY`, default EUR).
- Duplicate detection is **exact billed cents + calendar dates / same PO**, not OCR invoice capture and not fuzzy invoice-number typo matching (e.g. `INV-100` vs `INV-l00`). Confirming a duplicate voids the **new** invoice only; there is no automatic credit memo or supplier-portal dispute.
- Contract renewals do not auto-extend `end_date` or write a successor `CNT-` row. They create a standard PR with `source_contract_id` proposed. There is no CLM, e-sign, or vendor portal. APIs are demo-open (no JWT). Carrying `source_contract_id` onto the PO at convert time is out of scope.
- **SCIM is not implemented.** OIDC and SAML login are optional per customer and still end in email+password’s `pf_session` cookie (`SESSION_SECRET` signs it). Audit and compliance reports are Sprint 3: append-only triggers on `audit_logs` and the SSO evidence tables, a hash-chained `compliance_audit_events` ledger for local auth and admin changes, and read-only reports for admin and finance. See [SYSTEM_MANUAL.md](SYSTEM_MANUAL.md) §5.13.

## Customer isolation = DB per tenant

ProcureFlow isolates customers by giving each a **separate database** — a Turso (libSQL) database or a SQLite file. Schema and application code are shared; **data is not**. There is no shared-row `org_id` (or equivalent) multi-tenancy.

```
Customer A  →  TURSO_DATABASE_URL_A + token A  →  Vercel project A  (or PROCUREMENT_DB_PATH=acme.db)
Customer B  →  TURSO_DATABASE_URL_B + token B  →  Vercel project B  (or PROCUREMENT_DB_PATH=beta.db)
```

Pointing two deployments at the same URL merges those customers. Exactly one of the selected Turso pair (URL xor token) is refused by the server and by `npm run db:migrate` / `db:status` (fail-closed; the error names the missing variable; no silent local file). Preview selects the `TURSO_PREVIEW_*` pair. Both unset off Vercel is still local SQLite.

`db:migrate` runs `applySchema` (schema.sql + existing migrations, including `users.status` and `user_credentials`) and does **not** seed unless `--seed`. `bootstrap-org` then inserts the default five cost centers + FY 2026 budgets (idempotent; never wipes). `db:status` reports mode, table count, and user count without applying schema. Empty customer DBs have 0 users until first-admin bootstrap; the persona demo seed is optional and destructive. After the app is up, `npm run smoke` hits `/api/health`, `/api/auth/config`, and `/api/users` (local or Vercel `BASE_URL`).

Install path, Vercel per-customer projects, secrets (including `SESSION_SECRET` and optional IdP settings), first-admin bootstrap, smoke, and rollback: **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md)** (operator runbook) and **[DEPLOYMENT.md](DEPLOYMENT.md)** / [`scripts/provision-customer.md`](../scripts/provision-customer.md). Capabilities overview: **[SYSTEM_MANUAL.md](SYSTEM_MANUAL.md)**. Env template: [`.env.example`](../.env.example). Header persona switching is demo-only (`DEMO_PERSONA_SWITCHER=1`).

## Local vs Vercel / Turso

```
Laptop (no TURSO_*):  better-sqlite3 → server/data/procurement.db
Laptop (TURSO_* set): fetch POST /v2/pipeline → Turso (same path as Vercel)
Vercel:               Turso required; missing env → HTML/JSON 503 config page
```

The access layer (`server/src/db.js`, `tursoHttp.js`, `sqliteAdapter.js`) exposes `prepare` / `run` / `get` / `all` / `exec` / `transaction` for both backends. Route and service code is async so Turso HTTP is not left half-migrated. Transactions on Turso keep a Hrana **baton** so `BEGIN`/`COMMIT` share one connection.

Vercel entry: [`api/index.js`](../api/index.js) default-exports the Express app. PDF uploads with `Content-Type: application/pdf` are rewritten to [`api/invoice-proposal-upload.js`](../api/invoice-proposal-upload.js), which exports the same app and is the only function with `maxDuration` 60. CLI 59.x requires `vercel.json` `functions` patterns under `api/` (a root `app.js` key fails with unmatched-function-pattern). [`vercel.json`](../vercel.json) runs `npm run build` (Vite → `public/`) and includes `server/src/schema.sql` on both functions. Other `/api/*` requests rewrite to `api/index.js`. `express.static` is ignored on Vercel — static UI must live in `public/`. No scrape/cron job.

Create the Turso group and databases with `npm run turso:customer -- --slug <customer> --apply` (`turso group create procureflow-<customer>`, `turso db create … --group procureflow-<customer>` for production and preview, `turso db show … --url`, and `turso db tokens create …` — production database token, not an org JWT; classic libSQL, never `--tursodb`, never a new database in the default group). Then `npm run vercel:customer -- --slug <customer> --apply` writes separate Production and Preview secrets (preview URL and token from the `-preview` database, a different `SESSION_SECRET`, `PORTAL_TOKEN_SECRET`, `CRON_SECRET`, and `WEBHOOK_SIGNING_SECRET` on each environment, `PROCUREFLOW_TENANT` on both, secrets marked sensitive) and redeploys. The portal, cron, and webhook secrets are minted and are not copied from the shell. The command does not add a cron. Apply schema with `npm run provision:customer -- --with-org` (or `db:migrate` + `bootstrap-org`) — do not `npm run seed` unless you want a demo wipe. Then `BASE_URL=https://<customer>.vercel.app npm run smoke`. See **[CUSTOMER_ONBOARDING.md](CUSTOMER_ONBOARDING.md)**, **[CUSTOMER-DEPLOY-PLAN.md](CUSTOMER-DEPLOY-PLAN.md)**, and **[DEPLOYMENT.md](DEPLOYMENT.md)**.
