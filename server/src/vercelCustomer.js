/**
 * Ensure a per-customer Vercel project exists, link this checkout, write
 * per-environment secrets, redeploy, and wait until that Production deployment
 * is Ready.
 *
 * Isolation stays one Turso group + one production DB + one preview DB + one
 * Vercel project per customer (not org_id). Does not create a Turso database,
 * migrate, seed, or set DEMO_PERSONA_SWITCHER. Does not connect GitHub
 * auto-deploy (laptop vercel deploy / redeploy only).
 *
 * Production and Preview do not share a secret. Production Turso URL and token
 * come from the production database. Preview URL and token come from
 * `<db>-preview`. SESSION_SECRET, PORTAL_TOKEN_SECRET, CRON_SECRET, and
 * WEBHOOK_SIGNING_SECRET are minted independently for each environment
 * (at least 32 characters). The portal, cron, and webhook secrets are never
 * taken from the shell. PROCUREFLOW_TENANT is the slug on both, and it is
 * not a secret. Secret values are written with `vercel env add --sensitive`.
 * A key that is already set is left untouched unless --rotate is passed.
 * A shell that holds another customer's Turso URL or an unlabeled secret is
 * refused before any Turso or Vercel process starts. This command does not
 * add a cron and does not set WEBHOOK_TARGET_URL or SOURCING_ENABLED.
 *
 * Ready wait uses `vercel inspect <url-or-id> --json` (confirmed on Vercel CLI
 * 59.25.4). The CLI also has `inspect --wait`, but this command polls so the
 * timeout, sleep, and Ready/ERROR/CANCELED handling stay in-process and testable.
 * `--sensitive` is the Vercel CLI flag that stores the variable as Sensitive
 * (confirmed on Vercel CLI 59.x `vercel env add --help`).
 *
 *   npm run turso:customer -- --slug acme --apply   # first: print production exports
 *   npm run vercel:customer -- --slug acme
 *   npm run vercel:customer -- --slug acme --apply
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MIN_SESSION_SECRET_LENGTH, reusedSessionSecretError } from './auth.js';
import {
  customerShellGuardError,
  previewDatabaseName,
  SECRET_SLUG_ENV,
  SHELL_VALUE_KEYS,
  urlNamesDatabase
} from './customerShellGuard.js';
import { sameDatabaseHost } from './dbConfig.js';
import { alreadyInstalledLine } from './installState.js';
import { redactTursoUrl } from './provision.js';
import { PORTAL_SECRET_MIN_LENGTH } from './sourcingPortalTokens.js';

/** Production shell keys turso:customer still mints. Not the Preview Vercel set. */
export const CUSTOMER_ENV_KEYS = Object.freeze([
  'TURSO_DATABASE_URL',
  'TURSO_AUTH_TOKEN',
  'SESSION_SECRET'
]);

export const TENANT_ENV_KEY = 'PROCUREFLOW_TENANT';

export const VERCEL_ENV_TARGETS = Object.freeze(['production', 'preview']);

/**
 * Secrets minted per environment. A shell value is never written.
 * PORTAL_TOKEN_SECRET shorter than PORTAL_SECRET_MIN_LENGTH is treated as
 * unset (portal publish and the supplier portal return 503). CRON_SECRET is
 * a bearer token compared in constant time; unset answers 401. WEBHOOK_SIGNING_SECRET
 * is the HMAC-SHA256 key for X-ProcureFlow-Signature; unset skips delivery.
 * None of the three imposes a format beyond a non-empty string. Each mint is
 * 32-byte hex, which is at least 32 characters.
 */
export const APP_SECRET_KEYS = Object.freeze([
  'PORTAL_TOKEN_SECRET',
  'CRON_SECRET',
  'WEBHOOK_SIGNING_SECRET'
]);

/** Floor for every minted app secret. Portal tokens also enforce their own minimum. */
export const MIN_MINTED_APP_SECRET_LENGTH = 32;

export function requiredAppSecretLength(key) {
  if (key === 'PORTAL_TOKEN_SECRET') {
    return Math.max(MIN_MINTED_APP_SECRET_LENGTH, PORTAL_SECRET_MIN_LENGTH);
  }
  return MIN_MINTED_APP_SECRET_LENGTH;
}

/**
 * Deploy 1 §3.1 values this command writes. Preview does not receive the
 * production Turso URL or token. PROCUREFLOW_TENANT is plain config.
 * PORTAL_TOKEN_SECRET, CRON_SECRET, and WEBHOOK_SIGNING_SECRET are minted
 * independently for Production and Preview. Offboard removes them when they
 * are present.
 */
export const CUSTOMER_ENV_BINDINGS = Object.freeze([
  Object.freeze({
    key: 'TURSO_DATABASE_URL',
    target: 'production',
    sensitive: true,
    kind: 'production-url'
  }),
  Object.freeze({
    key: 'TURSO_AUTH_TOKEN',
    target: 'production',
    sensitive: true,
    kind: 'production-token'
  }),
  Object.freeze({
    key: 'SESSION_SECRET',
    target: 'production',
    sensitive: true,
    kind: 'session-production'
  }),
  Object.freeze({
    key: 'PORTAL_TOKEN_SECRET',
    target: 'production',
    sensitive: true,
    kind: 'portal-production'
  }),
  Object.freeze({
    key: 'CRON_SECRET',
    target: 'production',
    sensitive: true,
    kind: 'cron-production'
  }),
  Object.freeze({
    key: 'WEBHOOK_SIGNING_SECRET',
    target: 'production',
    sensitive: true,
    kind: 'webhook-production'
  }),
  Object.freeze({
    key: TENANT_ENV_KEY,
    target: 'production',
    sensitive: false,
    kind: 'tenant'
  }),
  Object.freeze({
    key: 'TURSO_PREVIEW_DATABASE_URL',
    target: 'preview',
    sensitive: true,
    kind: 'preview-url'
  }),
  Object.freeze({
    key: 'TURSO_PREVIEW_AUTH_TOKEN',
    target: 'preview',
    sensitive: true,
    kind: 'preview-token'
  }),
  Object.freeze({
    key: 'SESSION_SECRET',
    target: 'preview',
    sensitive: true,
    kind: 'session-preview'
  }),
  Object.freeze({
    key: 'PORTAL_TOKEN_SECRET',
    target: 'preview',
    sensitive: true,
    kind: 'portal-preview'
  }),
  Object.freeze({
    key: 'CRON_SECRET',
    target: 'preview',
    sensitive: true,
    kind: 'cron-preview'
  }),
  Object.freeze({
    key: 'WEBHOOK_SIGNING_SECRET',
    target: 'preview',
    sensitive: true,
    kind: 'webhook-preview'
  }),
  Object.freeze({
    key: TENANT_ENV_KEY,
    target: 'preview',
    sensitive: false,
    kind: 'tenant'
  })
]);

export const DEMO_PERSONA_SWITCHER_KEY = 'DEMO_PERSONA_SWITCHER';

export const DEFAULT_PROJECT_PREFIX = 'procureflow-';

export const VERCEL_GITHUB_LIMIT =
  'vercel project add does not connect GitHub. Production is deployed from this laptop (vercel deploy --prod / vercel redeploy). Git-push deploys still need a one-time Vercel↔GitHub connection in the dashboard.';

/** Default wait for Production readyState READY after redeploy/deploy. */
export const DEFAULT_VERCEL_READY_TIMEOUT_MS = 4 * 60 * 1000;

/** Pause between `vercel inspect --json` polls while the deployment is still building. */
export const DEFAULT_VERCEL_READY_POLL_MS = 5000;

export const DEPLOYMENT_INSPECT_DISPLAY = 'vercel inspect <new-deployment-url-or-id> --json';

export const PENDING_DEPLOYMENT_STATES = Object.freeze([
  'BUILDING',
  'QUEUED',
  'INITIALIZING'
]);

export const FAILED_DEPLOYMENT_STATES = Object.freeze([
  'ERROR',
  'CANCELED',
  'BLOCKED'
]);

export function readyWaitNote() {
  return `--apply polls ${DEPLOYMENT_INSPECT_DISPLAY} until readyState is READY`
    + ` (keeps waiting only while ${PENDING_DEPLOYMENT_STATES.join(', ')}).`
    + ` Default timeout ${DEFAULT_VERCEL_READY_TIMEOUT_MS} ms (VERCEL_READY_TIMEOUT_MS).`
    + ' It returns after Ready, so smoke can follow. Dry-run reads env names only and does not write.';
}

export const VERCEL_CUSTOMER_HELP = `ProcureFlow Vercel customer env (Production + Preview)

Usage:
  npm run vercel:customer -- --slug acme
  npm run vercel:customer -- --slug acme --dry-run
  npm run vercel:customer -- --slug acme --apply
  npm run vercel:customer -- --slug acme --project procureflow-acme --apply
  npm run vercel:customer -- --slug acme --db pf-acme-prod --apply

  --slug <customer>     Required. Default project name is procureflow-<slug>
  --project <name>      Override Vercel project name
  --db <name>           Turso database this shell's URL must name. Default
                        procureflow-<slug>. Use the same --db as turso:customer
                        when that command did not use the default name. Does
                        not change the Vercel project.
  --dry-run             Print the operator checklist + exact commands (default).
                        Exit 0. Reads \`vercel env ls\` (names only) when the
                        CLI is available and does not add, link, deploy, or
                        mint. A missing CLI still prints the plan.
  --apply               Ensure the Vercel project exists and this directory is
                        linked, then set per-environment env on Production and
                        Preview when each name is not already there, redeploy,
                        and wait until that Production deployment is Ready.
                        When the project is already linked and every name is
                        already set, prints "already installed:" and does not
                        mint, write, or redeploy unless --rotate.
                        Ready is \`vercel inspect <url-or-id> --json\`. Requires the Vercel
                        CLI and vercel login. Reads the preview database with
                        the Turso CLI when this shell does not already hold
                        that database's URL and token. Uses the CLI's current
                        team (vercel switch if you have more than one). Default
                        wait is ${DEFAULT_VERCEL_READY_TIMEOUT_MS} ms (override
                        with VERCEL_READY_TIMEOUT_MS). Exits non-zero on timeout,
                        ERROR, or CANCELED.
  --rotate              Pass --force to vercel env add so an existing key is
                        replaced. Without --rotate, a key that is already
                        present is reported and left untouched. Names come from
                        vercel env ls. Values are not read and are not printed.
  --help, -h            Show this help

Per environment (secrets are not copied from Production to Preview):
  Production  TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, SESSION_SECRET,
              PORTAL_TOKEN_SECRET, CRON_SECRET, WEBHOOK_SIGNING_SECRET
              (vercel env add --sensitive)
              ${TENANT_ENV_KEY}=<slug> (plain; no --sensitive)
  Preview     TURSO_PREVIEW_DATABASE_URL, TURSO_PREVIEW_AUTH_TOKEN,
              SESSION_SECRET, PORTAL_TOKEN_SECRET, CRON_SECRET,
              WEBHOOK_SIGNING_SECRET (vercel env add --sensitive; each
              secret minted separately, >= ${MIN_SESSION_SECRET_LENGTH} characters)
              ${TENANT_ENV_KEY}=<slug> (plain; no --sensitive)
  SESSION_SECRET is minted independently for each environment. A shell
  SESSION_SECRET that is already set and at least ${MIN_SESSION_SECRET_LENGTH} characters
  is used for Production only. Preview always gets a different value.
  A shorter shell SESSION_SECRET is refused and is not printed.
  PORTAL_TOKEN_SECRET, CRON_SECRET, and WEBHOOK_SIGNING_SECRET are minted
  independently for each environment (32-byte hex, at least
  ${MIN_MINTED_APP_SECRET_LENGTH} characters). A shell value of those three
  is never written. An unlabeled shell value is refused before any process
  starts and is not printed.
  This command does not add a cron and does not set WEBHOOK_TARGET_URL
  or SOURCING_ENABLED.
  Generate: openssl rand -hex 32

Shell guard (before any Turso or Vercel process): TURSO_DATABASE_URL, when
set, must name the database from --db, or procureflow-<slug> (host <database>
or <database>-<org>). TURSO_PREVIEW_DATABASE_URL, when set, must name that
database plus -preview.
A host such as procureflow-beta with --slug acme exits non-zero. The message
names the variable and the slug and does not print the value.
${SECRET_SLUG_ENV} is required when this shell already holds TURSO_AUTH_TOKEN,
TURSO_PREVIEW_AUTH_TOKEN, SESSION_SECRET, PORTAL_TOKEN_SECRET, CRON_SECRET, or
WEBHOOK_SIGNING_SECRET. It must equal --slug. It is not written to Vercel.

Does not create a Turso database, migrate, seed, or set DEMO_PERSONA_SWITCHER.
Dry-run does not mint secrets and does not call Vercel or Turso.

Project ensure (before env, on --apply):
  vercel project add procureflow-<slug>
    Idempotent. Vercel CLI 59 exits 0 if the project already exists (HTTP 409).
    Skipped when this directory is already linked to that project name.
  vercel link --yes --project procureflow-<slug>
    Skipped when already linked to that name.
  If .vercel/project.json names a different project, --apply stops and does
  not retarget it.

${VERCEL_GITHUB_LIMIT}

${readyWaitNote()}

Happy path:
  Preferred: npm run onboard:customer -- --slug <slug> --apply --email … --password … --smoke
  1. npm run turso:customer -- --slug <slug> --apply     # classic libSQL + exports
  2. npm run vercel:customer -- --slug <slug>            # dry-run (ensure + env + Ready wait)
  3. npm run vercel:customer -- --slug <slug> --apply    # project add, link, env, redeploy, wait Ready
  4. npm run provision:customer -- --with-org --email … --password …
  5. BASE_URL=https://procureflow-<slug>.vercel.app npm run smoke
     (--apply already waited for Production Ready, so smoke can follow immediately.
      GitHub auto-deploy is still a dashboard connection, not this command.)

See docs/DEPLOY_MANUAL.md. docs/CUSTOMER_ONBOARDING.md and docs/DEPLOYMENT.md point there.
`;

function write(stream, text) {
  if (!stream) return;
  if (typeof stream.write === 'function') stream.write(text);
}

function asTrimmed(value) {
  return value == null ? '' : String(value).trim();
}

function takeFlagValue(argv, i, current) {
  const eq = current.indexOf('=');
  if (eq !== -1) {
    return { value: current.slice(eq + 1), nextIndex: i };
  }
  const next = argv[i + 1];
  if (!next || next.startsWith('--')) {
    return { value: true, nextIndex: i };
  }
  return { value: next, nextIndex: i + 1 };
}

export function defaultProjectName(slug) {
  const normalized = asTrimmed(slug).toLowerCase();
  if (!normalized) return null;
  if (normalized.startsWith(DEFAULT_PROJECT_PREFIX)) return normalized;
  return `${DEFAULT_PROJECT_PREFIX}${normalized}`;
}

/** Same shape as turso:customer's database names. Empty or invalid is null. */
export function normalizeCustomerDatabaseName(raw) {
  const name = asTrimmed(raw).toLowerCase();
  if (!name) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(name)) return null;
  if (name.length > 64) return null;
  return name;
}

export function suggestedBaseUrl(projectName) {
  const name = asTrimmed(projectName);
  if (!name) return null;
  return `https://${name}.vercel.app`;
}

export function normalizeSlug(raw) {
  const slug = asTrimmed(raw).toLowerCase();
  if (!slug) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) return null;
  if (slug.length > 48) return null;
  return slug;
}

export function missingCustomerEnvKeys(env = process.env) {
  return CUSTOMER_ENV_KEYS.filter((key) => !asTrimmed(env[key]));
}

export function demoPersonaSwitcherSet(env = process.env) {
  const raw = asTrimmed(env[DEMO_PERSONA_SWITCHER_KEY]);
  if (!raw) return false;
  return raw !== '0' && raw.toLowerCase() !== 'false';
}

export function parseVercelCustomerArgs(argv = []) {
  const flags = new Set();
  const unknown = [];
  const values = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.add('help');
      continue;
    }
    if (arg === '--dry-run' || arg === '--dryrun') {
      flags.add('dryRun');
      continue;
    }
    if (arg === '--apply') {
      flags.add('apply');
      continue;
    }
    if (arg === '--rotate') {
      flags.add('rotate');
      continue;
    }
    if (arg === '--seed') {
      flags.add('seed');
      continue;
    }
    if (arg === '--json') {
      flags.add('json');
      continue;
    }
    if (
      arg === '--slug' || arg.startsWith('--slug=')
      || arg === '--project' || arg.startsWith('--project=')
      || arg === '--db' || arg.startsWith('--db=')
    ) {
      const key = arg.replace(/^--/, '').split('=')[0];
      const taken = takeFlagValue(argv, i, arg);
      values[key] = taken.value === true ? '' : taken.value;
      i = taken.nextIndex;
      continue;
    }
    unknown.push(arg);
  }

  const apply = flags.has('apply');
  const dryRunFlag = flags.has('dryRun');
  return {
    help: flags.has('help'),
    apply,
    dryRun: !apply,
    dryRunFlag,
    seed: flags.has('seed'),
    json: flags.has('json'),
    rotate: flags.has('rotate'),
    slug: values.slug != null ? String(values.slug).trim() : null,
    project: values.project != null ? String(values.project).trim() : null,
    db: values.db != null ? String(values.db).trim() : null,
    unknown
  };
}

export function envAddArgv(key, target, { rotate = false, sensitive = false } = {}) {
  const argv = ['env', 'add', key, target, '--yes'];
  if (sensitive) argv.push('--sensitive');
  if (rotate) argv.push('--force');
  return argv;
}

export function envAddDisplayCommand(key, target, {
  rotate = false,
  sensitive = false,
  source = null
} = {}) {
  const flags = `${sensitive ? ' --sensitive' : ''}${rotate ? ' --force' : ''}`;
  const shown = source || `"$${key}"`;
  return `printf '%s' ${shown} | vercel env add ${key} ${target} --yes${flags}`;
}

export function tursoShowUrlArgv(dbName) {
  return ['db', 'show', dbName, '--url'];
}

export function tursoTokensCreateArgv(dbName) {
  return ['db', 'tokens', 'create', dbName];
}

/** URL from `turso db show <db> --url`. Does not return the raw stdout. */
export function parseTursoCliUrl(stdout) {
  const text = asTrimmed(stdout);
  if (!text) return null;
  const match = text.match(/libsql:\/\/[^\s"'`]+/i)
    || text.match(/https:\/\/[^\s"'`]+/i);
  if (!match) return null;
  return match[0].replace(/[.,;]+$/, '');
}

/** Token from `turso db tokens create`. Does not return surrounding text. */
export function parseTursoCliToken(stdout) {
  const text = asTrimmed(stdout);
  if (!text) return null;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].replace(/^["']|["']$/g, '');
    if (!line || /\s/.test(line)) continue;
    if (line.startsWith('eyJ') || line.length >= 20) return line;
  }
  return null;
}

/**
 * Production keeps a labeled shell SESSION_SECRET when one is already set.
 * Preview is always a new value, and it is never that production secret.
 * Each value is at least 32 characters. The values are not printed.
 */
export function mintSessionSecrets({
  productionExisting = '',
  randomBytesFn = randomBytes
} = {}) {
  const existing = asTrimmed(productionExisting);
  const production = existing.length >= MIN_SESSION_SECRET_LENGTH
    ? existing
    : randomBytesFn(32).toString('hex');
  if (production.length < MIN_SESSION_SECRET_LENGTH) {
    return {
      ok: false,
      message: 'Could not mint a production SESSION_SECRET of at least '
        + `${MIN_SESSION_SECRET_LENGTH} characters. Nothing was written.`
    };
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const preview = randomBytesFn(32).toString('hex');
    if (preview.length >= MIN_SESSION_SECRET_LENGTH && preview !== production) {
      return { ok: true, production, preview };
    }
  }
  return {
    ok: false,
    message: 'Could not mint a preview SESSION_SECRET distinct from production. '
      + 'Nothing was written.'
  };
}

/**
 * Mint PORTAL_TOKEN_SECRET, CRON_SECRET, and WEBHOOK_SIGNING_SECRET for the
 * environments in `targetsByKey`. Does not read the shell. Each value is
 * 32-byte hex and is distinct from the others in this mint and from `avoid`
 * (the session secrets written in the same run). An empty target list mints
 * nothing. Values are not returned in the error message.
 */
export function mintAppSecrets({
  targetsByKey = new Map(),
  avoid = [],
  randomBytesFn = randomBytes
} = {}) {
  const used = new Set(avoid.map((value) => asTrimmed(value)).filter(Boolean));
  const values = new Map();
  for (const key of APP_SECRET_KEYS) {
    const targets = targetsByKey instanceof Map
      ? (targetsByKey.get(key) || [])
      : (targetsByKey[key] || []);
    const minLength = requiredAppSecretLength(key);
    for (const target of targets) {
      let value = '';
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = randomBytesFn(32).toString('hex');
        if (candidate.length >= minLength && !used.has(candidate)) {
          value = candidate;
          used.add(candidate);
          break;
        }
      }
      if (!value) {
        return {
          ok: false,
          message: `Could not mint a ${target} ${key} of at least ${minLength} characters, `
            + 'distinct from the other secrets in this run. Nothing was written. '
            + 'Values were not printed.'
        };
      }
      values.set(`${key}\0${target}`, value);
    }
  }
  return { ok: true, values };
}

/**
 * Pair Production and Preview values. Refuses a preview URL, token, session
 * secret, or minted app secret that equals the production one, and an app
 * secret that equals a session secret. Does not print the values.
 */
export function assignPerEnvironmentSecrets({
  slug,
  productionUrl,
  productionToken,
  previewUrl,
  previewToken,
  productionSession,
  previewSession,
  productionPortal,
  previewPortal,
  productionCron,
  previewCron,
  productionWebhook,
  previewWebhook
} = {}) {
  const problems = [];
  if (!asTrimmed(productionUrl) || !asTrimmed(productionToken)) {
    problems.push('Production Turso URL and token are both required.');
  }
  if (!asTrimmed(previewUrl) || !asTrimmed(previewToken)) {
    problems.push('Preview Turso URL and token are both required.');
  }
  if (asTrimmed(productionSession).length < MIN_SESSION_SECRET_LENGTH) {
    problems.push(
      `Production SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters.`
    );
  }
  if (asTrimmed(previewSession).length < MIN_SESSION_SECRET_LENGTH) {
    problems.push(
      `Preview SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters.`
    );
  }
  if (
    asTrimmed(productionSession)
    && asTrimmed(productionSession) === asTrimmed(previewSession)
  ) {
    problems.push('Preview SESSION_SECRET matches the production SESSION_SECRET.');
  }
  if (
    asTrimmed(productionToken)
    && asTrimmed(productionToken) === asTrimmed(previewToken)
  ) {
    problems.push('Preview auth token matches the production auth token.');
  }
  if (
    asTrimmed(productionUrl)
    && asTrimmed(previewUrl)
    && sameDatabaseHost(productionUrl, previewUrl)
  ) {
    problems.push('Preview database URL names the same host as the production database.');
  }
  const appPairs = [
    ['PORTAL_TOKEN_SECRET', productionPortal, previewPortal],
    ['CRON_SECRET', productionCron, previewCron],
    ['WEBHOOK_SIGNING_SECRET', productionWebhook, previewWebhook]
  ];
  const sessionValues = [asTrimmed(productionSession), asTrimmed(previewSession)].filter(Boolean);
  for (const [key, productionValue, previewValue] of appPairs) {
    const productionText = asTrimmed(productionValue);
    const previewText = asTrimmed(previewValue);
    const minLength = requiredAppSecretLength(key);
    if (productionText.length < minLength) {
      problems.push(`Production ${key} must be at least ${minLength} characters.`);
    }
    if (previewText.length < minLength) {
      problems.push(`Preview ${key} must be at least ${minLength} characters.`);
    }
    if (productionText && productionText === previewText) {
      problems.push(`Preview ${key} matches the production ${key}.`);
    }
    if (productionText && sessionValues.includes(productionText)) {
      problems.push(`Production ${key} matches a SESSION_SECRET.`);
    }
    if (previewText && sessionValues.includes(previewText)) {
      problems.push(`Preview ${key} matches a SESSION_SECRET.`);
    }
  }
  if (problems.length) {
    return {
      ok: false,
      message: `${problems.join(' ')} No environment variable was written. Values were not printed.`
    };
  }
  const tenant = asTrimmed(slug);
  const byKind = {
    'production-url': productionUrl,
    'production-token': productionToken,
    'session-production': productionSession,
    'portal-production': productionPortal,
    'cron-production': productionCron,
    'webhook-production': productionWebhook,
    'preview-url': previewUrl,
    'preview-token': previewToken,
    'session-preview': previewSession,
    'portal-preview': previewPortal,
    'cron-preview': previewCron,
    'webhook-preview': previewWebhook,
    tenant
  };
  return {
    ok: true,
    bindings: CUSTOMER_ENV_BINDINGS.map((binding) => ({
      ...binding,
      value: byKind[binding.kind]
    }))
  };
}

/** Names only. Do not pass a flag that asks the CLI to print values. */
export function envLsArgv(target) {
  return ['env', 'ls', target];
}

/**
 * Env-var names from `vercel env ls` text or JSON. Reads key/name fields and
 * the first column of a table. Does not return values.
 */
export function parseEnvLsNames(stdout) {
  const text = String(stdout || '').replace(/\u001b\[[0-9;]*m/g, '').trim();
  if (!text) return new Set();
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      return keysFromEnvLsJson(JSON.parse(text));
    } catch {
      // fall through to the table parser
    }
  }
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (!match) continue;
    const name = match[1];
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) continue;
    names.add(name);
  }
  return names;
}

function keysFromEnvLsJson(node, into = new Set()) {
  if (Array.isArray(node)) {
    for (const item of node) keysFromEnvLsJson(item, into);
    return into;
  }
  if (!node || typeof node !== 'object') return into;
  const key = typeof node.key === 'string'
    ? node.key
    : (typeof node.name === 'string' ? node.name : '');
  if (/^[A-Z][A-Z0-9_]*$/.test(key)) into.add(key);
  if (Array.isArray(node.envs)) keysFromEnvLsJson(node.envs, into);
  if (Array.isArray(node.env)) keysFromEnvLsJson(node.env, into);
  if (Array.isArray(node.environmentVariables)) {
    keysFromEnvLsJson(node.environmentVariables, into);
  }
  return into;
}

export function whoamiArgv() {
  return ['whoami'];
}

export function listProductionArgv() {
  return ['ls', '--environment', 'production'];
}

export function redeployArgv(deploymentIdOrUrl) {
  return ['redeploy', deploymentIdOrUrl, '--yes'];
}

export function deployProdArgv() {
  return ['deploy', '--prod', '--yes'];
}

export function deploymentInspectArgv(deploymentIdOrUrl) {
  return ['inspect', deploymentIdOrUrl, '--json'];
}

export function resolveReadyTimeoutMs(env = process.env) {
  const raw = asTrimmed(env.VERCEL_READY_TIMEOUT_MS);
  if (!raw) return DEFAULT_VERCEL_READY_TIMEOUT_MS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_VERCEL_READY_TIMEOUT_MS;
  return n;
}

export function normalizeDeploymentState(value) {
  if (value == null) return null;
  const text = String(value).replace(/\u001b\[[0-9;]*m/g, '').trim();
  if (!text) return null;
  const upper = text.toUpperCase();
  if (upper === 'CANCELLED') return 'CANCELED';
  if (
    PENDING_DEPLOYMENT_STATES.includes(upper)
    || FAILED_DEPLOYMENT_STATES.includes(upper)
    || upper === 'READY'
  ) {
    return upper;
  }
  const labeled = text.match(
    /(?:readyState|status|state)\s*[:=]\s*["']?(INITIALIZING|QUEUED|BUILDING|READY|ERROR|CANCELED|CANCELLED|BLOCKED)\b/i
  );
  if (labeled) {
    return labeled[1].toUpperCase() === 'CANCELLED' ? 'CANCELED' : labeled[1].toUpperCase();
  }
  const all = [...text.matchAll(
    /\b(INITIALIZING|QUEUED|BUILDING|READY|ERROR|CANCELED|CANCELLED|BLOCKED)\b/gi
  )];
  if (!all.length) return null;
  const found = all[all.length - 1][1].toUpperCase();
  return found === 'CANCELLED' ? 'CANCELED' : found;
}

export function parseInspectReadyState(stdout) {
  const text = asTrimmed(stdout).replace(/\u001b\[[0-9;]*m/g, '');
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const raw = parsed.readyState || parsed.status || parsed.state;
      const normalized = normalizeDeploymentState(raw);
      if (normalized) return normalized;
    }
  } catch {
    // plain-text `vercel inspect` summary
  }
  return normalizeDeploymentState(text);
}

export function classifyDeploymentState(state) {
  if (!state) return 'unknown';
  if (state === 'READY') return 'ready';
  if (PENDING_DEPLOYMENT_STATES.includes(state)) return 'pending';
  if (FAILED_DEPLOYMENT_STATES.includes(state)) return 'failed';
  return 'unknown';
}

export function pickDeploymentRef(stdout, { projectName } = {}) {
  const text = String(stdout || '');
  if (!asTrimmed(text)) return null;
  let parsedUrl = null;
  let parsedId = null;
  try {
    const parsed = JSON.parse(text);
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    if (obj && typeof obj === 'object') {
      const rawUrl = obj.url || obj.deploymentUrl;
      const uid = obj.uid || obj.id;
      if (uid && /^dpl_/.test(String(uid))) parsedId = String(uid);
      if (rawUrl) {
        parsedUrl = /^https?:/i.test(String(rawUrl))
          ? String(rawUrl)
          : `https://${rawUrl}`;
      }
    }
  } catch {
    // redeploy/deploy stdout is usually a bare URL
  }
  const urls = [];
  if (parsedUrl) urls.push(parsedUrl);
  const re = /https:\/\/[a-z0-9._-]+\.vercel\.app/gi;
  let match = re.exec(text);
  while (match) {
    urls.push(match[0]);
    match = re.exec(text);
  }
  const alias = projectName
    ? `https://${String(projectName).toLowerCase()}.vercel.app`
    : null;
  const unique = urls.find((url) => !alias || url.toLowerCase() !== alias);
  if (unique) return unique;
  if (parsedId) return parsedId;
  const dpl = text.match(/\bdpl_[A-Za-z0-9]+\b/);
  if (urls[0]) return urls[0];
  if (dpl) return dpl[0];
  return null;
}

export function formatMissingDeploymentRef() {
  return [
    'Redeploy finished but no deployment URL or id was found to inspect.',
    'Refusing to treat the deploy as Ready.',
    'Check the Vercel dashboard for the Production deployment, then redeploy if needed:',
    '  vercel ls --environment production',
    '  vercel redeploy <deployment-url-or-id>'
  ].join('\n');
}

export function formatDeploymentWaitFailure({
  deploymentRef,
  state,
  timedOut,
  timeoutMs,
  inspect,
  env = process.env,
  extraValues = []
} = {}) {
  const ref = deploymentRef || '(unknown deployment)';
  if (timedOut) {
    const seconds = Math.round((timeoutMs || 0) / 1000);
    return [
      `Timed out after ${seconds}s waiting for Production deployment ${ref} to become Ready (last state: ${state || 'unknown'}).`,
      'Env was updated and a deploy was triggered, but this command stops here so smoke does not hit a deployment that is still building.',
      'Check the Vercel dashboard, or inspect and redeploy:',
      `  vercel inspect ${ref}`,
      `  vercel redeploy ${ref}`,
      'Then re-run once that deployment is Ready.'
    ].join('\n');
  }
  if (classifyDeploymentState(state) === 'failed') {
    return [
      `Production deployment ${ref} is ${state} (not Ready).`,
      'Check the Vercel dashboard for the build error, then redeploy:',
      `  vercel inspect ${ref} --logs`,
      `  vercel redeploy ${ref}`
    ].join('\n');
  }
  const detail = redactSecrets(
    asTrimmed(inspect?.stderr || inspect?.stdout || ''),
    env,
    extraValues
  );
  const snippet = detail
    ? detail.split('\n').slice(0, 8).join('\n')
    : '';
  return [
    `Could not read a deployment state from vercel inspect ${ref} --json (exit ${inspect?.code ?? 'unknown'}).`,
    'Check the Vercel dashboard, then redeploy if the build failed:',
    `  vercel inspect ${ref}`,
    `  vercel redeploy ${ref}`,
    snippet || null
  ].filter((line) => line != null).join('\n');
}

export async function waitForDeploymentReady({
  deploymentRef,
  inspect,
  timeoutMs = DEFAULT_VERCEL_READY_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_VERCEL_READY_POLL_MS,
  sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
  now = () => Date.now()
} = {}) {
  if (!deploymentRef) {
    return {
      ok: false,
      deploymentRef: null,
      state: null,
      timedOut: false,
      unparsed: true,
      inspect: null
    };
  }
  const started = now();
  for (;;) {
    const result = await inspect(deploymentRef);
    const state = parseInspectReadyState(result?.stdout);
    const kind = classifyDeploymentState(state);
    if (kind === 'ready') {
      return { ok: true, deploymentRef, state, timedOut: false, inspect: result };
    }
    if (kind === 'failed') {
      return { ok: false, deploymentRef, state, timedOut: false, inspect: result };
    }
    if (kind !== 'pending') {
      return {
        ok: false,
        deploymentRef,
        state,
        timedOut: false,
        unparsed: true,
        inspect: result
      };
    }
    if (now() - started >= timeoutMs) {
      return { ok: false, deploymentRef, state, timedOut: true, inspect: result };
    }
    const remaining = timeoutMs - (now() - started);
    await sleep(Math.max(0, Math.min(pollIntervalMs, remaining)));
    if (now() - started >= timeoutMs) {
      return { ok: false, deploymentRef, state, timedOut: true, inspect: result };
    }
  }
}

export function projectAddArgv(projectName) {
  return ['project', 'add', projectName];
}

export function projectLinkArgv(projectName) {
  return ['link', '--yes', '--project', projectName];
}

export function projectInspectArgv() {
  return ['project', 'inspect', '--json'];
}

function shellWord(value) {
  const text = String(value);
  if (/^[A-Za-z0-9._:@%+=,/~-]+$/.test(text)) return text;
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

export function projectAddDisplay(projectName) {
  return `vercel project add ${shellWord(projectName)}`;
}

export function projectLinkDisplay(projectName) {
  return `vercel link --yes --project ${shellWord(projectName)}`;
}

export function plannedEnsureCommands(projectName) {
  return [
    {
      argv: projectAddArgv(projectName),
      display: projectAddDisplay(projectName),
      note: 'idempotent — Vercel CLI exits 0 when the project already exists (HTTP 409). Skipped if this directory is already linked to this project name.'
    },
    {
      argv: projectLinkArgv(projectName),
      display: projectLinkDisplay(projectName),
      note: 'skipped if this directory is already linked to this project name. A different linked project fails closed (no retarget).'
    }
  ];
}

export function projectNamesMatch(left, right) {
  const a = asTrimmed(left).toLowerCase();
  const b = asTrimmed(right).toLowerCase();
  return Boolean(a) && a === b;
}

export function projectAddOk(result) {
  if (!result) return false;
  if (result.code === 0) return true;
  const text = `${result.stdout || ''}\n${result.stderr || ''}`;
  return /already exists/i.test(text) || /\b409\b/.test(text);
}

export function readLinkedProject(cwd, {
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync
} = {}) {
  const file = path.join(cwd, '.vercel', 'project.json');
  if (!existsSync(file)) {
    return {
      linked: false,
      projectName: null,
      projectId: null,
      orgId: null,
      unreadable: false
    };
  }
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return {
      linked: true,
      projectName: null,
      projectId: null,
      orgId: null,
      unreadable: true
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      linked: true,
      projectName: null,
      projectId: null,
      orgId: null,
      unreadable: true
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      linked: true,
      projectName: null,
      projectId: null,
      orgId: null,
      unreadable: true
    };
  }
  return {
    linked: true,
    projectName: asTrimmed(parsed.projectName) || null,
    projectId: asTrimmed(parsed.projectId) || null,
    orgId: asTrimmed(parsed.orgId) || null,
    unreadable: false
  };
}

export function parseProjectInspectName(stdout) {
  const text = asTrimmed(stdout);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    const name = parsed?.name || parsed?.project?.name;
    return asTrimmed(name) || null;
  } catch {
    const match = text.match(/^\s*Name\s+(\S+)/im);
    return match ? match[1] : null;
  }
}

export function formatWrongProjectStop({ linkedName, projectName }) {
  return [
    `This directory is linked to Vercel project "${linkedName}", not "${projectName}".`,
    'Refusing to retarget another customer (no project add, no vercel link, no env changes).',
    `Pass --project ${linkedName} if that link is the customer you mean,`,
    `or use a checkout that is unlinked or already linked to ${projectName}.`,
    'Do not delete .vercel/project.json unless you have confirmed which customer it belongs to.'
  ].join('\n');
}

export function formatUnreadableLinkStop({ projectName }) {
  return [
    'This directory has .vercel/project.json but the linked project name could not be read.',
    `Refusing to retarget it onto ${projectName}.`,
    'Confirm which customer the link belongs to before removing .vercel/project.json.'
  ].join('\n');
}

export function formatEnsureFailure({ projectName, phase, code }) {
  return [
    `Failed to ${phase} Vercel project ${projectName} (vercel exit ${code}).`,
    'No env vars were changed.',
    VERCEL_GITHUB_LIMIT,
    'If the CLI cannot create the project (team permissions or scope), create it in the',
    'dashboard under the same team, then re-run. Do not attach this customer to another project.',
    `  vercel link --yes --project ${projectName}`
  ].join('\n');
}

export function parseDeploymentTarget(stdout) {
  const text = asTrimmed(stdout);
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.deployments)
        ? parsed.deployments
        : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rawUrl = item.url || item.name;
      const uid = item.uid || item.id || rawUrl;
      if (!rawUrl && !uid) continue;
      const url = rawUrl
        ? (/^https?:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`)
        : null;
      return { url, uid: uid || url };
    }
  } catch {
    // plain-text vercel ls table
  }
  const httpsMatch = text.match(/https:\/\/[a-z0-9._-]+\.vercel\.app/i);
  if (httpsMatch) {
    return { url: httpsMatch[0], uid: httpsMatch[0] };
  }
  const hostMatch = text.match(/\b[a-z0-9._-]+\.vercel\.app\b/i);
  if (hostMatch) {
    const url = `https://${hostMatch[0]}`;
    return { url, uid: url };
  }
  return null;
}

export function redactSecrets(text, env = process.env, extraValues = []) {
  let out = String(text || '');
  for (const key of SHELL_VALUE_KEYS) {
    const val = asTrimmed(env[key]);
    if (val.length >= 4) {
      out = out.split(val).join(`$${key}`);
    }
  }
  const extras = [...extraValues]
    .map((value) => asTrimmed(value))
    .filter((value) => value.length >= 4)
    .sort((left, right) => right.length - left.length);
  for (const value of extras) {
    if (out.includes(value)) out = out.split(value).join('[redacted]');
  }
  return out;
}

export function describeReadyEnv(env = process.env) {
  const lines = [];
  const url = asTrimmed(env.TURSO_DATABASE_URL);
  const token = asTrimmed(env.TURSO_AUTH_TOKEN);
  const secret = asTrimmed(env.SESSION_SECRET);
  lines.push(url
    ? `  TURSO_DATABASE_URL     set  ${redactTursoUrl(url) || '(set)'}`
    : '  TURSO_DATABASE_URL     unset (read from the production database on --apply)');
  lines.push(token
    ? `  TURSO_AUTH_TOKEN       set  (length ${token.length}, not printed)`
    : '  TURSO_AUTH_TOKEN       unset (minted from the production database on --apply)');
  lines.push(secret
    ? `  SESSION_SECRET         set  (length ${secret.length}, not printed; Production only)`
    : '  SESSION_SECRET         unset (minted separately for Production and Preview on --apply)');
  for (const key of APP_SECRET_KEYS) {
    const value = asTrimmed(env[key]);
    lines.push(value
      ? `  ${key}  set in this shell (length ${value.length}, not printed; not copied to Vercel)`
      : `  ${key}  unset (minted separately for Production and Preview on --apply)`);
  }
  const slugLabel = asTrimmed(env[SECRET_SLUG_ENV]);
  const slugShown = slugLabel && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(slugLabel) && slugLabel.length <= 48
    ? slugLabel.toLowerCase()
    : (slugLabel ? 'set (value not printed)' : 'unset');
  lines.push(`  ${SECRET_SLUG_ENV}  ${slugShown} (shell label, not written to Vercel)`);
  if (demoPersonaSwitcherSet(env)) {
    lines.push(
      `  DEMO_PERSONA_SWITCHER  set in this shell — will NOT be copied to Vercel`
    );
  } else {
    lines.push('  DEMO_PERSONA_SWITCHER  unset (leave unset on the customer project)');
  }
  return lines.join('\n');
}

function mintedAppKey(kind) {
  if (kind === 'portal-production' || kind === 'portal-preview') return 'PORTAL_TOKEN_SECRET';
  if (kind === 'cron-production' || kind === 'cron-preview') return 'CRON_SECRET';
  if (kind === 'webhook-production' || kind === 'webhook-preview') return 'WEBHOOK_SIGNING_SECRET';
  return null;
}

function bindingSource(binding, { slug, dbName, previewDb }) {
  const appKey = mintedAppKey(binding.kind);
  if (appKey) return `"<minted ${binding.target} ${appKey}>"`;
  if (binding.kind === 'tenant') return `'${slug}'`;
  if (binding.kind === 'session-preview') return '"<minted preview SESSION_SECRET>"';
  if (binding.kind === 'session-production') return '"$SESSION_SECRET"';
  if (binding.kind === 'preview-url') return `"$(turso db show ${previewDb} --url)"`;
  if (binding.kind === 'preview-token') return `"$(turso db tokens create ${previewDb})"`;
  if (binding.kind === 'production-url') {
    return `"$TURSO_DATABASE_URL or turso db show ${dbName} --url"`;
  }
  return `"$TURSO_AUTH_TOKEN or turso db tokens create ${dbName}"`;
}

function bindingChecklist(binding, { slug, previewDb }) {
  const appKey = mintedAppKey(binding.kind);
  if (appKey) {
    const minLength = requiredAppSecretLength(appKey);
    const distinct = binding.target === 'preview' ? ', different from production' : '';
    return `  [ ] Set ${appKey} on ${binding.target} (sensitive; minted${distinct}, at least ${minLength} characters, not taken from the shell)`;
  }
  if (binding.kind === 'tenant') {
    return `  [ ] Set ${TENANT_ENV_KEY}=${slug} on ${binding.target} (plain config, both environments)`;
  }
  if (binding.kind === 'session-production') {
    return '  [ ] Set SESSION_SECRET on production (sensitive; minted for production, at least 32 characters)';
  }
  if (binding.kind === 'session-preview') {
    return '  [ ] Set SESSION_SECRET on preview (sensitive; a different mint, at least 32 characters, not the production secret)';
  }
  if (binding.kind === 'preview-url') {
    return `  [ ] Set TURSO_PREVIEW_DATABASE_URL on preview (sensitive; turso db show ${previewDb} --url, not the production URL)`;
  }
  if (binding.kind === 'preview-token') {
    return `  [ ] Set TURSO_PREVIEW_AUTH_TOKEN on preview (sensitive; turso db tokens create ${previewDb}, not the production token)`;
  }
  if (binding.kind === 'production-url') {
    return '  [ ] Set TURSO_DATABASE_URL on production (sensitive; production database only, not copied to Preview)';
  }
  return '  [ ] Set TURSO_AUTH_TOKEN on production (sensitive; production database token only, not copied to Preview)';
}

export function buildApplyPlan({
  slug,
  projectName,
  dbName = null,
  rotate = false
} = {}) {
  const database = dbName || defaultProjectName(slug);
  const previewDb = previewDatabaseName(database);
  const envCommands = CUSTOMER_ENV_BINDINGS.map((binding) => ({
    kind: 'env-upsert',
    key: binding.key,
    target: binding.target,
    sensitive: binding.sensitive,
    bindingKind: binding.kind,
    argv: envAddArgv(binding.key, binding.target, {
      rotate,
      sensitive: binding.sensitive
    }),
    display: envAddDisplayCommand(binding.key, binding.target, {
      rotate,
      sensitive: binding.sensitive,
      source: bindingSource(binding, { slug, dbName: database, previewDb })
    })
  }));
  const listEnv = rotate
    ? []
    : VERCEL_ENV_TARGETS.map((target) => ({
      argv: envLsArgv(target),
      display: `vercel env ls ${target}   # names only; existing keys are left untouched`
    }));
  return {
    slug,
    projectName,
    dbName: database,
    previewDb,
    baseUrl: suggestedBaseUrl(projectName),
    whoami: { argv: whoamiArgv(), display: 'vercel whoami' },
    ensureCommands: plannedEnsureCommands(projectName),
    rotate: Boolean(rotate),
    listEnv,
    envCommands,
    checklist: CUSTOMER_ENV_BINDINGS.map((binding) => bindingChecklist(binding, {
      slug,
      previewDb
    })),
    listProduction: {
      argv: listProductionArgv(),
      display: 'vercel ls --environment production'
    },
    redeployDisplay: 'vercel redeploy <latest-production-deployment> --yes',
    deployFallbackDisplay: 'vercel deploy --prod --yes',
    inspectDisplay: DEPLOYMENT_INSPECT_DISPLAY,
    readyWaitNote: readyWaitNote(),
    skipped: [DEMO_PERSONA_SWITCHER_KEY]
  };
}

export function formatVercelDetectionLines(detection) {
  if (!detection || detection.available === false) {
    return [
      'Detection (read-only): not read (Vercel CLI unavailable). --apply will check again. No write was performed.'
    ];
  }
  const lines = ['Detection (read-only, no writes):'];
  if (detection.linked) {
    lines.push(`  ${alreadyInstalledLine(`Vercel project ${detection.projectName}`)}`);
  } else {
    lines.push(`  Vercel project ${detection.projectName}: not linked`);
  }
  const names = detection.namesByTarget || {};
  for (const binding of CUSTOMER_ENV_BINDINGS) {
    const present = names[binding.target] instanceof Set
      ? names[binding.target].has(binding.key)
      : false;
    lines.push(present
      ? `  ${alreadyInstalledLine(`${binding.key} on ${binding.target}`)}`
      : `  ${binding.key} on ${binding.target}: not installed`);
  }
  return lines;
}

export function formatDryRunReport({
  slug,
  projectName,
  dbName = null,
  env = process.env,
  rotate = false,
  detection = null
} = {}) {
  const plan = buildApplyPlan({ slug, projectName, dbName, rotate });
  const lines = [
    'ProcureFlow Vercel customer env (dry-run — no Vercel mutation)',
    '',
    ...(detection ? [...formatVercelDetectionLines(detection), ''] : []),
    `Customer slug:  ${slug}`,
    `Project name:   ${projectName}`,
    `Production DB:  ${plan.dbName}`,
    `Preview DB:     ${plan.previewDb}`,
    `Suggested URL:  ${plan.baseUrl}`,
    '',
    'Shell env (values not printed). Missing Turso values are read on --apply.',
    'SESSION_SECRET, PORTAL_TOKEN_SECRET, CRON_SECRET, and WEBHOOK_SIGNING_SECRET',
    'are minted per environment on --apply. The portal, cron, and webhook secrets',
    'are not taken from the shell. Dry-run does not mint and does not print values.',
    describeReadyEnv(env),
    '',
    'Checklist (separate Production and Preview secrets):',
    `  [ ] Ensure project ${projectName} (create if missing; reuse if it exists)`,
    `  [ ] Link this directory to ${projectName} (skip if already linked to that name)`,
    '  [ ] Stop if this directory is linked to a different project (do not retarget)',
    ...plan.checklist,
    rotate
      ? '  [ ] --rotate: replace keys that are already set (vercel env add --force)'
      : '  [ ] Leave a key that is already set untouched (pass --rotate to replace it)',
    `  [ ] Leave ${DEMO_PERSONA_SWITCHER_KEY} unset`,
    '  [ ] Redeploy so env takes effect',
    '  [ ] Wait until that Production deployment is Ready',
    '',
    'Commands that --apply would run (secret values stay on stdin, never argv):',
    `  ${plan.whoami.display}`,
    ...plan.ensureCommands.flatMap((cmd) => (
      cmd.note ? [`  ${cmd.display}`, `    (${cmd.note})`] : [`  ${cmd.display}`]
    )),
    ...plan.listEnv.map((cmd) => `  ${cmd.display}`),
    ...plan.envCommands.map((cmd) => `  ${cmd.display}`),
    `  ${plan.listProduction.display}`,
    `  ${plan.redeployDisplay}`,
    `  (if no production deployment yet: ${plan.deployFallbackDisplay})`,
    `  ${plan.inspectDisplay}`,
    `    (${plan.readyWaitNote})`,
    '',
    VERCEL_GITHUB_LIMIT,
    'Does not create a Turso database, migrate, seed, or set DEMO_PERSONA_SWITCHER.',
    '',
    'Next:',
    `  npm run vercel:customer -- --slug ${slug} --apply`,
    '  npm run provision:customer -- --with-org --email admin@customer.com --password \'…\'',
    `  BASE_URL=${plan.baseUrl} npm run smoke`
  ];
  return `${lines.join('\n')}\n`;
}

export function formatApplyReport({
  slug,
  projectName,
  baseUrl,
  redeployed,
  skippedKeys = [],
  wroteEnv = true
} = {}) {
  const url = baseUrl || suggestedBaseUrl(projectName);
  let envLine;
  if (!skippedKeys.length) {
    envLine = 'Production and Preview env set with separate secrets. '
      + `${TENANT_ENV_KEY} is the slug on both.`;
  } else if (!wroteEnv) {
    envLine = 'Production and Preview env left untouched (already set). Pass --rotate to replace.';
  } else {
    envLine = 'Production and Preview env set where missing; already-present keys were left untouched. Pass --rotate to replace.';
  }
  const skippedRedeploy = redeployed === 'skipped (already installed)';
  const lines = [
    'ProcureFlow Vercel customer env applied',
    '',
    `Customer slug:  ${slug}`,
    `Project name:   ${projectName}`,
    envLine,
    skippedRedeploy
      ? 'Redeploy:       skipped (already installed)'
      : `Redeploy:       ${redeployed || 'triggered'}`,
    skippedRedeploy ? 'Production:     not redeployed' : 'Production:     Ready',
    'DEMO_PERSONA_SWITCHER left unset',
    VERCEL_GITHUB_LIMIT,
    '',
    'Next (same TURSO_* already in this shell):',
    '  npm run provision:customer -- --with-org --email admin@customer.com --password \'…\'',
    `  BASE_URL=${url} npm run smoke`,
    '',
    'Secrets stay in this shell and in Vercel env — not in git.'
  ];
  return `${lines.join('\n')}\n`;
}

export function resolveVercelBin(env = process.env) {
  const override = asTrimmed(env.VERCEL_CLI);
  return override || 'vercel';
}

export function runProcess(command, args, {
  spawnFn = spawn,
  cwd,
  env,
  stdin
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code, stdout, stderr, error) => {
      if (settled) return;
      settled = true;
      resolve({
        code: code == null ? 1 : code,
        stdout: stdout || '',
        stderr: stderr || '',
        error
      });
    };

    let child;
    try {
      child = spawnFn(command, args, {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe']
      });
    } catch (error) {
      finish(error?.code === 'ENOENT' ? 127 : 1, '', error?.message || String(error), error);
      return;
    }

    if (!child || typeof child.on !== 'function') {
      finish(1, '', 'spawn did not return a ChildProcess', new Error('invalid spawn'));
      return;
    }

    let stdout = '';
    let stderr = '';
    if (child.stdout && typeof child.stdout.on === 'function') {
      child.stdout.on('data', (chunk) => { stdout += chunk; });
    }
    if (child.stderr && typeof child.stderr.on === 'function') {
      child.stderr.on('data', (chunk) => { stderr += chunk; });
    }

    if (child.stdin) {
      if (stdin != null && typeof child.stdin.end === 'function') {
        child.stdin.end(stdin);
      } else if (typeof child.stdin.end === 'function') {
        child.stdin.end();
      }
    }

    child.on('error', (error) => {
      if (error?.code === 'ENOENT') {
        finish(127, stdout, stderr || error.message, error);
        return;
      }
      finish(1, stdout, stderr || error?.message || String(error), error);
    });
    child.on('close', (code) => finish(code, stdout, stderr));
  });
}

async function runVercelCommand(args, {
  spawnFn,
  cwd,
  env,
  stdin,
  vercelBin
}) {
  return runProcess(vercelBin, args, {
    spawnFn,
    cwd,
    env,
    stdin
  });
}

function printCommandOutput(stream, text, env, extraValues = []) {
  const redacted = redactSecrets(asTrimmed(text), env, extraValues);
  if (redacted) write(stream, `${redacted}\n`);
}

function shellPairUsable({
  url,
  token,
  dbName,
  forbidUrl = '',
  forbidToken = ''
}) {
  if (!asTrimmed(url) || !asTrimmed(token)) return false;
  if (!urlNamesDatabase(url, dbName)) return false;
  if (forbidToken && token === forbidToken) return false;
  if (forbidUrl && sameDatabaseHost(url, forbidUrl)) return false;
  return true;
}

async function readTursoPair({
  dbName,
  runTurso,
  forbidUrl = '',
  forbidToken = ''
}) {
  const shown = await runTurso(tursoShowUrlArgv(dbName));
  if (shown.code !== 0) {
    return {
      ok: false,
      message: `Failed to read the URL for ${dbName} (turso db show --url, exit ${shown.code}). `
        + 'No environment variable was written.',
      stderr: shown.stderr || shown.stdout
    };
  }
  const url = parseTursoCliUrl(shown.stdout);
  if (!url || !urlNamesDatabase(url, dbName)) {
    return {
      ok: false,
      message: `turso db show ${dbName} --url did not return a URL for that database. `
        + 'No environment variable was written. The output was not printed.'
    };
  }
  if (forbidUrl && sameDatabaseHost(url, forbidUrl)) {
    return {
      ok: false,
      message: `The URL for ${dbName} names the same host as the other environment's database. `
        + 'No environment variable was written. The URL was not printed.'
    };
  }
  const created = await runTurso(tursoTokensCreateArgv(dbName));
  if (created.code !== 0) {
    return {
      ok: false,
      message: `Failed to mint a database token for ${dbName} (turso db tokens create, exit ${created.code}). `
        + 'No environment variable was written.',
      stderr: created.stderr || created.stdout
    };
  }
  const token = parseTursoCliToken(created.stdout);
  if (!token) {
    return {
      ok: false,
      message: `turso db tokens create ${dbName} did not return a token. `
        + 'No environment variable was written. The output was not printed.'
    };
  }
  if (forbidToken && token === forbidToken) {
    return {
      ok: false,
      message: `The token for ${dbName} matches the other environment's token. `
        + 'No environment variable was written. The token was not printed.'
    };
  }
  return { ok: true, url, token };
}

export async function ensureVercelProjectLink({
  projectName,
  cwd,
  runCommand,
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync,
  stdout,
  stderr,
  env = process.env
} = {}) {
  const linked = readLinkedProject(cwd, { existsSync, readFileSync });
  if (linked.unreadable) {
    write(stderr, `${formatUnreadableLinkStop({ projectName })}\n`);
    return { ok: false, code: 1, skipped: false };
  }

  if (linked.linked) {
    let linkedName = linked.projectName;
    if (!linkedName) {
      write(
        stdout,
        'Linked .vercel/project.json has no projectName. Confirming with vercel project inspect --json…\n'
      );
      const inspected = await runCommand(projectInspectArgv());
      printCommandOutput(stdout, inspected.stdout, env);
      if (inspected.code !== 0) {
        write(
          stderr,
          'Could not confirm the linked Vercel project name (vercel project inspect --json failed).\n'
            + `Refusing to retarget this directory onto ${projectName}.\n`
        );
        printCommandOutput(stderr, inspected.stderr || inspected.stdout, env);
        return { ok: false, code: inspected.code || 1, skipped: false };
      }
      linkedName = parseProjectInspectName(inspected.stdout);
      if (!linkedName) {
        write(
          stderr,
          'vercel project inspect did not return a project name.\n'
            + `Refusing to retarget this directory onto ${projectName}.\n`
        );
        return { ok: false, code: 1, skipped: false };
      }
    }
    if (!projectNamesMatch(linkedName, projectName)) {
      write(stderr, `${formatWrongProjectStop({ linkedName, projectName })}\n`);
      return { ok: false, code: 1, skipped: false, wrongProject: true };
    }
    write(stdout, `Already linked to ${projectName} — skipping project add and link.\n`);
    return { ok: true, code: 0, skipped: true };
  }

  write(
    stdout,
    `Ensuring Vercel project ${projectName} (create if missing, reuse if it exists)…\n`
  );
  const added = await runCommand(projectAddArgv(projectName));
  printCommandOutput(stdout, added.stdout, env);
  if (!projectAddOk(added)) {
    write(stderr, `${formatEnsureFailure({ projectName, phase: 'create', code: added.code })}\n`);
    printCommandOutput(stderr, added.stderr || added.stdout, env);
    return { ok: false, code: added.code || 1, skipped: false };
  }
  if (added.code !== 0) {
    write(stdout, `Project ${projectName} already exists — reusing it.\n`);
  }

  write(stdout, `Linking this directory to ${projectName}…\n`);
  const link = await runCommand(projectLinkArgv(projectName));
  printCommandOutput(stdout, link.stdout, env);
  if (link.code !== 0) {
    write(stderr, `${formatEnsureFailure({ projectName, phase: 'link', code: link.code })}\n`);
    printCommandOutput(stderr, link.stderr || link.stdout, env);
    return { ok: false, code: link.code || 1, skipped: false };
  }
  return { ok: true, code: 0, skipped: false, linked: true };
}

export async function probeVercelCustomerState({
  spawnFn = spawn,
  cwd = process.cwd(),
  env = process.env,
  projectName,
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync
} = {}) {
  const vercelBin = resolveVercelBin(env);
  const run = async (args) => {
    try {
      return await runProcess(vercelBin, args, { spawnFn, cwd, env });
    } catch (error) {
      return {
        code: 1,
        stdout: '',
        stderr: error?.message || String(error),
        thrown: true
      };
    }
  };
  const whoami = await run(whoamiArgv());
  if (whoami.thrown || whoami.code !== 0) {
    return { available: false, projectName };
  }
  const linked = readLinkedProject(cwd, { existsSync, readFileSync });
  const namesByTarget = {};
  for (const target of VERCEL_ENV_TARGETS) {
    const listed = await run(envLsArgv(target));
    if (listed.thrown || listed.code !== 0) {
      return { available: false, projectName };
    }
    namesByTarget[target] = parseEnvLsNames(listed.stdout);
  }
  const linkedName = linked.linked ? linked.projectName : '';
  return {
    available: true,
    projectName,
    linked: Boolean(linked.linked) && projectNamesMatch(linkedName, projectName),
    namesByTarget
  };
}

export async function runVercelCustomerCli({
  argv = [],
  env = process.env,
  stdout = process.stdout,
  stderr = process.stderr,
  cwd = process.cwd(),
  spawnFn = spawn,
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync,
  sleep,
  now,
  pollIntervalMs = DEFAULT_VERCEL_READY_POLL_MS,
  randomBytesFn = randomBytes,
  returnResult = false
} = {}) {
  const finish = (code, extras = {}) => (
    returnResult
      ? { code, step: extras.step || (code === 0 ? 'done' : 'failed') }
      : code
  );
  const args = parseVercelCustomerArgs(argv);
  if (args.help) {
    write(stdout, VERCEL_CUSTOMER_HELP);
    return 0;
  }
  if (args.seed) {
    write(
      stderr,
      'vercel:customer never seeds and does not migrate.\n'
        + 'Real customer: vercel env + redeploy, then npm run provision:customer.\n'
        + 'Demo wipe (destructive): npm run seed\n'
    );
    return 1;
  }
  if (args.json) {
    write(stderr, 'vercel:customer does not support --json.\n');
    return 1;
  }
  if (args.unknown.length) {
    write(stderr, `Unknown argument: ${args.unknown[0]}\n${VERCEL_CUSTOMER_HELP}`);
    return 1;
  }
  if (args.apply && args.dryRunFlag) {
    write(stderr, 'Use either --dry-run (default) or --apply, not both.\n');
    return 1;
  }
  if (!args.slug) {
    write(
      stderr,
      '--slug is required (example: --slug acme → project procureflow-acme).\n'
        + VERCEL_CUSTOMER_HELP
    );
    return 1;
  }

  const slug = normalizeSlug(args.slug);
  if (!slug) {
    write(
      stderr,
      `Invalid --slug "${args.slug}". Use a lowercase customer short name (letters, numbers, hyphens), e.g. acme.\n`
    );
    return 1;
  }

  const projectName = args.project
    ? asTrimmed(args.project)
    : defaultProjectName(slug);
  if (!projectName) {
    write(stderr, 'Could not derive a Vercel project name. Pass --project <name>.\n');
    return 1;
  }

  let dbName = defaultProjectName(slug);
  if (args.db != null) {
    dbName = normalizeCustomerDatabaseName(args.db);
    if (!dbName) {
      write(
        stderr,
        `Invalid --db "${args.db}". Use a lowercase Turso database name (letters, numbers, hyphens), e.g. procureflow-acme.\n`
      );
      return 1;
    }
  }

  const shortSecret = reusedSessionSecretError(env);
  if (shortSecret) {
    write(stderr, `${shortSecret.message}\n`);
    return 1;
  }

  const shellGuard = customerShellGuardError({
    env,
    slug,
    dbName
  });
  if (shellGuard) {
    write(stderr, `${shellGuard.message}\n`);
    return 1;
  }

  if (!args.apply) {
    const detection = await probeVercelCustomerState({
      spawnFn,
      cwd,
      env,
      projectName,
      existsSync,
      readFileSync
    });
    write(stdout, formatDryRunReport({
      slug,
      projectName,
      dbName,
      env,
      rotate: args.rotate,
      detection
    }));
    return finish(0, { step: 'dry-run' });
  }

  const vercelBin = resolveVercelBin(env);
  const childEnv = { ...process.env, ...env };
  const runOpts = {
    spawnFn,
    cwd,
    env: childEnv,
    vercelBin
  };

  write(stdout, `Applying Vercel env for ${projectName} (Production + Preview)…\n`);

  const whoami = await runVercelCommand(whoamiArgv(), runOpts);
  if (whoami.code === 127) {
    write(
      stderr,
      'Vercel CLI was not found on PATH. Install it (npm i -g vercel) and run vercel login.\n'
        + 'Dry-run needs no CLI: npm run vercel:customer -- --slug ' + slug + '\n'
    );
    return 1;
  }
  if (whoami.code !== 0) {
    write(
      stderr,
      'Vercel CLI is not logged in. Run: vercel login\n'
    );
    printCommandOutput(stderr, whoami.stderr || whoami.stdout, env);
    return 1;
  }
  printCommandOutput(stdout, whoami.stdout, env);

  const ensured = await ensureVercelProjectLink({
    projectName,
    cwd,
    existsSync,
    readFileSync,
    stdout,
    stderr,
    env,
    runCommand: (commandArgs) => runVercelCommand(commandArgs, runOpts)
  });
  if (!ensured.ok) return ensured.code || 1;

  const plan = buildApplyPlan({
    slug,
    projectName,
    dbName,
    rotate: args.rotate
  });
  const presentByTarget = new Map();
  if (!args.rotate) {
    for (const target of VERCEL_ENV_TARGETS) {
      const listed = await runVercelCommand(envLsArgv(target), runOpts);
      if (listed.code !== 0) {
        write(
          stderr,
          `Could not list ${target} environment names (vercel env ls ${target}, exit ${listed.code}). `
            + 'Refusing to add or overwrite. Values were not read.\n'
        );
        printCommandOutput(stderr, listed.stderr, env);
        return 1;
      }
      presentByTarget.set(target, parseEnvLsNames(listed.stdout));
    }
  }

  const willWrite = (key, target) => {
    if (args.rotate) return true;
    const present = presentByTarget.get(target);
    return !(present && present.has(key));
  };
  const needsProductionCreds = willWrite('TURSO_DATABASE_URL', 'production')
    || willWrite('TURSO_AUTH_TOKEN', 'production');
  const needsPreviewUrl = willWrite('TURSO_PREVIEW_DATABASE_URL', 'preview');
  const needsPreviewToken = willWrite('TURSO_PREVIEW_AUTH_TOKEN', 'preview');
  const needsSession = willWrite('SESSION_SECRET', 'production')
    || willWrite('SESSION_SECRET', 'preview');

  const secretValues = [];
  const noteSecret = (value) => {
    const text = asTrimmed(value);
    if (text.length >= 4) secretValues.push(text);
  };
  const tursoBin = asTrimmed(env.TURSO_CLI) || 'turso';
  const runTurso = (commandArgs) => runProcess(tursoBin, commandArgs, {
    spawnFn,
    cwd,
    env: childEnv
  });

  let productionUrl = asTrimmed(env.TURSO_DATABASE_URL);
  let productionToken = asTrimmed(env.TURSO_AUTH_TOKEN);
  if (needsProductionCreds && !shellPairUsable({
    url: productionUrl,
    token: productionToken,
    dbName
  })) {
    const read = await readTursoPair({ dbName, runTurso });
    if (!read.ok) {
      write(stderr, `${read.message}\n`);
      if (read.stderr) printCommandOutput(stderr, read.stderr, env, secretValues);
      return 1;
    }
    productionUrl = read.url;
    productionToken = read.token;
  }
  noteSecret(productionUrl);
  noteSecret(productionToken);

  let previewUrl = asTrimmed(env.TURSO_PREVIEW_DATABASE_URL);
  let previewToken = asTrimmed(env.TURSO_PREVIEW_AUTH_TOKEN);
  const previewDb = previewDatabaseName(dbName);
  const previewShellOk = shellPairUsable({
    url: previewUrl,
    token: previewToken,
    dbName: previewDb,
    forbidUrl: productionUrl,
    forbidToken: productionToken
  });
  if ((needsPreviewUrl || needsPreviewToken) && !previewShellOk) {
    const read = await readTursoPair({
      dbName: previewDb,
      runTurso,
      forbidUrl: productionUrl,
      forbidToken: productionToken
    });
    if (!read.ok) {
      write(stderr, `${read.message}\n`);
      if (read.stderr) printCommandOutput(stderr, read.stderr, env, secretValues);
      return 1;
    }
    previewUrl = read.url;
    previewToken = read.token;
  }
  noteSecret(previewUrl);
  noteSecret(previewToken);

  let productionSession = asTrimmed(env.SESSION_SECRET);
  let previewSession = '';
  if (needsSession) {
    const minted = mintSessionSecrets({
      productionExisting: productionSession,
      randomBytesFn
    });
    if (!minted.ok) {
      write(stderr, `${minted.message}\n`);
      return 1;
    }
    productionSession = minted.production;
    previewSession = minted.preview;
  }
  noteSecret(productionSession);
  noteSecret(previewSession);

  const writingPreviewTurso = needsPreviewUrl || needsPreviewToken;
  const writingProductionTurso = needsProductionCreds;
  const writingPreviewSession = willWrite('SESSION_SECRET', 'preview');
  const writingProductionSession = willWrite('SESSION_SECRET', 'production');
  if (writingProductionTurso && (!productionUrl || !productionToken)) {
    write(stderr, 'Production Turso URL and token are both required. No environment variable was written.\n');
    return 1;
  }
  if (writingPreviewTurso && (!previewUrl || !previewToken)) {
    write(stderr, 'Preview Turso URL and token are both required. No environment variable was written.\n');
    return 1;
  }
  if (writingProductionSession && productionSession.length < MIN_SESSION_SECRET_LENGTH) {
    write(stderr, `Production SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters. No environment variable was written.\n`);
    return 1;
  }
  if (writingPreviewSession && previewSession.length < MIN_SESSION_SECRET_LENGTH) {
    write(stderr, `Preview SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters. No environment variable was written.\n`);
    return 1;
  }
  if (
    writingPreviewSession
    && productionSession
    && previewSession === productionSession
  ) {
    write(stderr, 'Preview SESSION_SECRET matches the production SESSION_SECRET. No environment variable was written. Values were not printed.\n');
    return 1;
  }
  if (writingPreviewTurso && productionToken && previewToken === productionToken) {
    write(stderr, 'Preview auth token matches the production auth token. No environment variable was written. Values were not printed.\n');
    return 1;
  }
  if (writingPreviewTurso && productionUrl && previewUrl && sameDatabaseHost(previewUrl, productionUrl)) {
    write(stderr, 'Preview database URL names the same host as the production database. No environment variable was written. The URL was not printed.\n');
    return 1;
  }
  const appTargets = new Map();
  for (const key of APP_SECRET_KEYS) {
    const targets = VERCEL_ENV_TARGETS.filter((target) => willWrite(key, target));
    if (targets.length) appTargets.set(key, targets);
  }
  const appSecrets = new Map();
  if (appTargets.size) {
    const avoid = [productionSession, previewSession];
    for (const key of APP_SECRET_KEYS) {
      const shellValue = asTrimmed(env[key]);
      if (shellValue) avoid.push(shellValue);
    }
    const mintedApps = mintAppSecrets({
      targetsByKey: appTargets,
      avoid,
      randomBytesFn
    });
    if (!mintedApps.ok) {
      write(stderr, `${mintedApps.message}\n`);
      return 1;
    }
    for (const [mapKey, value] of mintedApps.values) {
      appSecrets.set(mapKey, value);
      noteSecret(value);
    }
  }
  const valueByCommand = new Map([
    [`TURSO_DATABASE_URL\0production`, productionUrl],
    [`TURSO_AUTH_TOKEN\0production`, productionToken],
    [`SESSION_SECRET\0production`, productionSession],
    [`${TENANT_ENV_KEY}\0production`, slug],
    [`TURSO_PREVIEW_DATABASE_URL\0preview`, previewUrl],
    [`TURSO_PREVIEW_AUTH_TOKEN\0preview`, previewToken],
    [`SESSION_SECRET\0preview`, previewSession],
    [`${TENANT_ENV_KEY}\0preview`, slug]
  ]);
  for (const [mapKey, value] of appSecrets) {
    valueByCommand.set(mapKey, value);
  }

  const skippedKeys = [];
  let wroteEnv = false;
  for (const cmd of plan.envCommands) {
    if (!willWrite(cmd.key, cmd.target)) {
      skippedKeys.push(`${cmd.key} on ${cmd.target}`);
      write(
        stdout,
        `${cmd.key} is already set on ${cmd.target} — left untouched. `
          + 'Pass --rotate to replace it. The value was not read.\n'
      );
      continue;
    }
    const value = asTrimmed(valueByCommand.get(`${cmd.key}\0${cmd.target}`));
    if (!value) {
      write(
        stderr,
        `Refusing to set ${cmd.key} on ${cmd.target} without a value. Nothing further was written.\n`
      );
      return 1;
    }
    noteSecret(cmd.sensitive ? value : '');
    write(stdout, `Setting ${cmd.key} on ${cmd.target}…\n`);
    const result = await runVercelCommand(cmd.argv, {
      ...runOpts,
      stdin: value
    });
    printCommandOutput(stdout, result.stdout, env, secretValues);
    if (result.code !== 0) {
      write(
        stderr,
        `Failed to set ${cmd.key} on ${cmd.target} (vercel exit ${result.code}).\n`
      );
      printCommandOutput(stderr, result.stderr || result.stdout, env, secretValues);
      return 1;
    }
    wroteEnv = true;
  }

  if (!wroteEnv && !args.rotate) {
    if (ensured.skipped) {
      write(stdout, `${alreadyInstalledLine(`Vercel project ${projectName}`)}\n`);
    }
    for (const label of skippedKeys) {
      write(stdout, `${alreadyInstalledLine(label)}\n`);
    }
    write(stdout, formatApplyReport({
      slug,
      projectName,
      baseUrl: suggestedBaseUrl(projectName),
      redeployed: 'skipped (already installed)',
      skippedKeys,
      wroteEnv: false
    }));
    return finish(0, { step: 'skipped' });
  }

  write(stdout, 'Triggering production redeploy so env takes effect…\n');
  const listed = await runVercelCommand(listProductionArgv(), runOpts);
  printCommandOutput(stdout, listed.stdout, env, secretValues);
  if (listed.code !== 0) {
    write(stderr, 'Failed to list production deployments.\n');
    printCommandOutput(stderr, listed.stderr || listed.stdout, env, secretValues);
    return 1;
  }

  const target = parseDeploymentTarget(listed.stdout);
  let deployStdout;
  if (target?.uid) {
    const redeploy = await runVercelCommand(redeployArgv(target.uid), runOpts);
    printCommandOutput(stdout, redeploy.stdout, env, secretValues);
    if (redeploy.code !== 0) {
      write(stderr, `vercel redeploy failed (exit ${redeploy.code}).\n`);
      printCommandOutput(stderr, redeploy.stderr || redeploy.stdout, env, secretValues);
      return 1;
    }
    deployStdout = redeploy.stdout;
  } else {
    write(
      stdout,
      'No production deployment found to rebuild. Creating one with vercel deploy --prod --yes.\n'
    );
    const deployed = await runVercelCommand(deployProdArgv(), runOpts);
    printCommandOutput(stdout, deployed.stdout, env, secretValues);
    if (deployed.code !== 0) {
      write(stderr, `vercel deploy --prod failed (exit ${deployed.code}).\n`);
      printCommandOutput(stderr, deployed.stderr || deployed.stdout, env, secretValues);
      return 1;
    }
    deployStdout = deployed.stdout;
  }

  const deploymentRef = pickDeploymentRef(deployStdout, { projectName });
  if (!deploymentRef) {
    write(stderr, `${formatMissingDeploymentRef()}\n`);
    return 1;
  }

  const timeoutMs = resolveReadyTimeoutMs(env);
  write(
    stdout,
    `Waiting for Production deployment ${deploymentRef} to become Ready`
      + ` (timeout ${timeoutMs} ms)…\n`
  );
  const waited = await waitForDeploymentReady({
    deploymentRef,
    timeoutMs,
    pollIntervalMs,
    sleep,
    now,
    inspect: (ref) => runVercelCommand(deploymentInspectArgv(ref), runOpts)
  });
  if (!waited.ok) {
    write(stderr, `${formatDeploymentWaitFailure({
      ...waited,
      timeoutMs,
      env,
      extraValues: secretValues
    })}\n`);
    if (!waited.unparsed && waited.inspect?.stderr) {
      printCommandOutput(stderr, waited.inspect.stderr, env, secretValues);
    }
    return 1;
  }
  write(stdout, `Production deployment ${deploymentRef} is Ready.\n`);

  if (demoPersonaSwitcherSet(env)) {
    write(
      stdout,
      'Note: DEMO_PERSONA_SWITCHER is set in this shell and was not copied to Vercel.\n'
    );
  }

  write(stdout, formatApplyReport({
    slug,
    projectName,
    baseUrl: suggestedBaseUrl(projectName),
    redeployed: deploymentRef,
    skippedKeys,
    wroteEnv
  }));
  return finish(0, { step: 'done' });
}
