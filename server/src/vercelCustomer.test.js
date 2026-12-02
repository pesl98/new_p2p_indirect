import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  CUSTOMER_ENV_BINDINGS,
  CUSTOMER_ENV_KEYS,
  DEMO_PERSONA_SWITCHER_KEY,
  TENANT_ENV_KEY,
  VERCEL_CUSTOMER_HELP,
  VERCEL_ENV_TARGETS,
  assignPerEnvironmentSecrets,
  buildApplyPlan,
  defaultProjectName,
  envAddArgv,
  envLsArgv,
  formatDryRunReport,
  mintSessionSecrets,
  parseEnvLsNames,
  missingCustomerEnvKeys,
  normalizeSlug,
  parseDeploymentTarget,
  parseInspectReadyState,
  parseProjectInspectName,
  parseVercelCustomerArgs,
  pickDeploymentRef,
  projectAddArgv,
  projectAddOk,
  projectLinkArgv,
  readLinkedProject,
  redactSecrets,
  resolveReadyTimeoutMs,
  runProcess,
  runVercelCustomerCli,
  suggestedBaseUrl,
  tursoShowUrlArgv,
  tursoTokensCreateArgv,
  waitForDeploymentReady,
  DEFAULT_VERCEL_READY_TIMEOUT_MS
} from './vercelCustomer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function captureStreams() {
  const stdout = { text: '', write(chunk) { this.text += chunk; } };
  const stderr = { text: '', write(chunk) { this.text += chunk; } };
  return { stdout, stderr };
}

function readyEnv(extra = {}) {
  return {
    TURSO_DATABASE_URL: 'libsql://procureflow-acme.turso.io',
    TURSO_AUTH_TOKEN: 'tok_test_secret_value',
    SESSION_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    PROCUREFLOW_SECRET_SLUG: 'acme',
    ...extra
  };
}

function inspectJson(state, extra = {}) {
  return `${JSON.stringify({
    id: 'dpl_new',
    url: 'procureflow-acme-abc123.vercel.app',
    target: 'production',
    readyState: state,
    ...extra
  })}\n`;
}

const PREVIEW_TOKEN = 'preview-db-token-distinct-from-production';

function answerTurso(args, { onStdin } = {}) {
  if (args[0] !== 'db') return null;
  if (args[1] === 'show') {
    return fakeChild({ stdout: `libsql://${args[2]}.turso.io\n`, onStdin });
  }
  if (args[1] === 'tokens' && args[2] === 'create') {
    const name = String(args[3]);
    const token = name.endsWith('-preview')
      ? PREVIEW_TOKEN
      : `production-token-for-${name}`;
    return fakeChild({ stdout: `${token}\n`, onStdin });
  }
  return null;
}

function fakeChild({
  exitCode = 0,
  stdout = '',
  stderr = '',
  errorCode,
  onStdin
} = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = {
    end(data) {
      if (onStdin) onStdin(data);
    }
  };
  queueMicrotask(() => {
    if (errorCode) {
      const err = new Error(`spawn error ${errorCode}`);
      err.code = errorCode;
      child.emit('error', err);
      return;
    }
    if (stdout) child.stdout.emit('data', stdout);
    if (stderr) child.stderr.emit('data', stderr);
    child.emit('close', exitCode);
  });
  return child;
}

function linkedProjectFs(name = 'procureflow-acme') {
  return {
    existsSync(file) {
      return String(file).endsWith(`${path.sep}.vercel${path.sep}project.json`);
    },
    readFileSync(file) {
      if (!String(file).endsWith(`${path.sep}.vercel${path.sep}project.json`)) {
        throw new Error(`unexpected read ${file}`);
      }
      return JSON.stringify({
        projectId: 'prj_test',
        orgId: 'team_test',
        projectName: name
      });
    }
  };
}

describe('vercel:customer arg parsing', () => {
  test('parses slug, project, apply, dry-run, and equals-form flags', () => {
    const args = parseVercelCustomerArgs([
      '--slug', 'acme',
      '--project=procureflow-acme',
      '--apply'
    ]);
    assert.equal(args.slug, 'acme');
    assert.equal(args.project, 'procureflow-acme');
    assert.equal(args.apply, true);
    assert.equal(args.dryRun, false);
    assert.equal(args.help, false);

    const dry = parseVercelCustomerArgs(['--slug=beta', '--dry-run']);
    assert.equal(dry.slug, 'beta');
    assert.equal(dry.apply, false);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.dryRunFlag, true);
  });

  test('dry-run is the default when --apply is omitted', () => {
    const args = parseVercelCustomerArgs(['--slug', 'acme']);
    assert.equal(args.apply, false);
    assert.equal(args.dryRun, true);
    assert.equal(args.dryRunFlag, false);
  });

  test('unknown flags are collected; --seed is tracked', () => {
    const args = parseVercelCustomerArgs(['--slug', 'acme', '--wipe', '--seed']);
    assert.deepEqual(args.unknown, ['--wipe']);
    assert.equal(args.seed, true);
  });

  test('default project name is procureflow-<slug>', () => {
    assert.equal(defaultProjectName('acme'), 'procureflow-acme');
    assert.equal(defaultProjectName('procureflow-beta'), 'procureflow-beta');
    assert.equal(suggestedBaseUrl('procureflow-acme'), 'https://procureflow-acme.vercel.app');
  });

  test('normalizeSlug accepts lowercase hyphenated names and rejects junk', () => {
    assert.equal(normalizeSlug('Acme'), 'acme');
    assert.equal(normalizeSlug('acme-corp'), 'acme-corp');
    assert.equal(normalizeSlug(''), null);
    assert.equal(normalizeSlug('-acme'), null);
    assert.equal(normalizeSlug('acme_corp'), null);
  });
});

describe('vercel:customer env gating', () => {
  test('missingCustomerEnvKeys lists only unset required keys', () => {
    assert.deepEqual(
      missingCustomerEnvKeys({}),
      ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'SESSION_SECRET']
    );
    assert.deepEqual(
      missingCustomerEnvKeys({
        TURSO_DATABASE_URL: 'libsql://x.turso.io',
        TURSO_AUTH_TOKEN: '  ',
        SESSION_SECRET: 'abc'
      }),
      ['TURSO_AUTH_TOKEN']
    );
    assert.deepEqual(missingCustomerEnvKeys(readyEnv()), []);
  });

  test('apply plan writes separate secrets per environment and skips the demo switcher', () => {
    const plan = buildApplyPlan({ slug: 'acme', projectName: 'procureflow-acme' });
    assert.equal(plan.envCommands.length, CUSTOMER_ENV_BINDINGS.length);
    assert.deepEqual(
      plan.envCommands.map((c) => [c.key, c.target, c.sensitive]),
      CUSTOMER_ENV_BINDINGS.map((binding) => [binding.key, binding.target, binding.sensitive])
    );
    assert.equal(plan.envCommands.some((c) => c.key === 'TURSO_DATABASE_URL' && c.target === 'preview'), false);
    assert.equal(plan.envCommands.some((c) => c.key === 'TURSO_AUTH_TOKEN' && c.target === 'preview'), false);
    assert.equal(plan.previewDb, 'procureflow-acme-preview');
    assert.deepEqual(envAddArgv('SESSION_SECRET', 'preview', { sensitive: true }), [
      'env', 'add', 'SESSION_SECRET', 'preview', '--yes', '--sensitive'
    ]);
    assert.deepEqual(envAddArgv('SESSION_SECRET', 'preview', { sensitive: true, rotate: true }), [
      'env', 'add', 'SESSION_SECRET', 'preview', '--yes', '--sensitive', '--force'
    ]);
    assert.deepEqual(envAddArgv(TENANT_ENV_KEY, 'production'), [
      'env', 'add', TENANT_ENV_KEY, 'production', '--yes'
    ]);
    assert.equal(plan.envCommands.every((c) => !c.argv.includes('--force')), true);
    assert.equal(
      plan.envCommands.filter((c) => c.sensitive).every((c) => c.argv.includes('--sensitive')),
      true
    );
    assert.equal(
      plan.envCommands.filter((c) => !c.sensitive).every((c) => !c.argv.includes('--sensitive')),
      true
    );
    const rotated = buildApplyPlan({
      slug: 'acme',
      projectName: 'procureflow-acme',
      rotate: true
    });
    assert.equal(rotated.envCommands.every((c) => c.argv.includes('--force')), true);
    assert.deepEqual(plan.skipped, [DEMO_PERSONA_SWITCHER_KEY]);
    const display = plan.envCommands.map((c) => c.display).join('\n');
    assert.doesNotMatch(display, /DEMO_PERSONA_SWITCHER/);
    assert.match(display, /minted preview SESSION_SECRET/);
    assert.doesNotMatch(display, /\$SESSION_SECRET" \| vercel env add SESSION_SECRET preview/);
  });

  test('parseEnvLsNames reads key names and drops values', () => {
    const secret = 'value-that-must-not-be-a-name';
    const fromJson = parseEnvLsNames(JSON.stringify([
      { key: 'TURSO_DATABASE_URL', value: secret, target: ['production'] },
      { key: 'SESSION_SECRET', value: 'Encrypted' }
    ]));
    assert.deepEqual([...fromJson].sort(), ['SESSION_SECRET', 'TURSO_DATABASE_URL']);
    assert.equal(fromJson.has(secret), false);

    const fromTable = parseEnvLsNames([
      ' name                       value               environments',
      ` TURSO_AUTH_TOKEN            ${secret}           Production`,
      ' SESSION_SECRET              Encrypted           Preview'
    ].join('\n'));
    assert.deepEqual([...fromTable].sort(), ['SESSION_SECRET', 'TURSO_AUTH_TOKEN']);
    assert.equal(fromTable.has(secret), false);
    assert.equal(parseEnvLsNames('No Environment Variables found\n').size, 0);
  });
});

describe('vercel:customer CLI (no live Vercel)', () => {
  test('--help documents dry-run vs apply and does not spawn', async () => {
    let spawned = false;
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--help'],
      stdout,
      stderr,
      spawnFn() {
        spawned = true;
        return fakeChild();
      }
    });
    assert.equal(code, 0);
    assert.equal(spawned, false);
    assert.equal(stdout.text, VERCEL_CUSTOMER_HELP);
    assert.match(stdout.text, /--dry-run/);
    assert.match(stdout.text, /--apply/);
    assert.match(stdout.text, /Dry-run does not mint secrets/);
    assert.match(stdout.text, /--sensitive/);
    assert.match(stdout.text, new RegExp(TENANT_ENV_KEY));
    assert.match(stdout.text, /DEMO_PERSONA_SWITCHER/);
    assert.match(stdout.text, /vercel project add/);
    assert.match(stdout.text, /vercel link --yes --project/);
    assert.match(stdout.text, /does not connect GitHub/);
    assert.doesNotMatch(stdout.text, /does not create Vercel projects/);
  });

  test('refuses missing --slug', async () => {
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: [],
      env: readyEnv(),
      stdout,
      stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /--slug is required/);
    assert.match(stderr.text, /--apply/);
  });

  test('refuses apply without --slug', async () => {
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--apply'],
      env: readyEnv(),
      stdout: captureStreams().stdout,
      stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /--slug is required/);
  });

  test('dry-run with an empty shell prints the per-environment plan and does not write', async () => {
    const calls = [];
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme'],
      env: {},
      cwd: '/tmp/unlinked-acme',
      stdout,
      stderr,
      existsSync: () => false,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env' && args[1] === 'ls') return fakeChild({ stdout: 'No Environment Variables found\n' });
        return fakeChild({ exitCode: 1, stderr: 'unexpected\n' });
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls.some((args) => args[0] === 'link' || (args[0] === 'env' && args[1] === 'add') || args[0] === 'redeploy' || args[0] === 'deploy'), false);
    assert.match(stdout.text, /TURSO_AUTH_TOKEN\s+unset/);
    assert.match(stdout.text, /SESSION_SECRET\s+unset/);
    assert.match(stdout.text, /minted separately for Production and Preview/);
    assert.match(stdout.text, /TURSO_PREVIEW_DATABASE_URL on preview/);
    assert.match(stdout.text, /PROCUREFLOW_TENANT=acme on production/);
    assert.match(stdout.text, /PROCUREFLOW_TENANT=acme on preview/);
    assert.doesNotMatch(stdout.text, /Set TURSO_DATABASE_URL on preview/);
    assert.doesNotMatch(stdout.text, /Set TURSO_AUTH_TOKEN on preview/);
    assert.doesNotMatch(stderr.text, /tok_/);
  });

  test('refuses a SESSION_SECRET shorter than 32 characters without printing it', async () => {
    const short = 'short-session-secret';
    let spawned = false;
    const { stdout, stderr } = captureStreams();
    const env = {
      ...readyEnv(),
      SESSION_SECRET: short
    };
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      stdout,
      stderr,
      spawnFn() {
        spawned = true;
        throw new Error('should not spawn');
      }
    });
    assert.equal(code, 1);
    assert.equal(spawned, false);
    assert.match(stderr.text, /SESSION_SECRET is too short/);
    assert.match(stderr.text, /openssl rand -hex 32/);
    assert.equal(stderr.text.includes(short), false);
    assert.equal(stdout.text.includes(short), false);
    const accepted = 'b'.repeat(32);
    const dry = captureStreams();
    const dryCode = await runVercelCustomerCli({
      argv: ['--slug', 'acme'],
      env: { ...readyEnv(), SESSION_SECRET: accepted },
      stdout: dry.stdout,
      stderr: dry.stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(dryCode, 0, dry.stderr.text);
    assert.equal(dry.stdout.text.includes(accepted), false);
    assert.match(dry.stdout.text, /SESSION_SECRET/);
  });

  test('--apply with an empty shell reads both databases and mints two session secrets', async () => {
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    let sessionDraw = 0;
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: {},
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      randomBytesFn(n) {
        sessionDraw += 1;
        return Buffer.alloc(n, sessionDraw);
      },
      spawnFn(command, args) {
        calls.push({ command, args: [...args] });
        const onStdin = (data) => stdinValues.push({ args: [...args], data: String(data) });
        const turso = answerTurso(args, { onStdin });
        if (turso) return turso;
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n', onStdin });
        if (args[0] === 'env' && args[1] === 'ls') {
          return fakeChild({ stdout: 'No Environment Variables found\n', onStdin });
        }
        if (args[0] === 'env' && args[1] === 'add') return fakeChild({ stdout: 'Created\n', onStdin });
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{ uid: 'dpl_acme123', url: 'procureflow-acme.vercel.app' }]),
            onStdin
          });
        }
        if (args[0] === 'redeploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n', onStdin });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY'), onStdin });
        throw new Error(`unexpected spawn ${command} ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    const tursoCalls = calls.filter((c) => c.command === 'turso').map((c) => c.args);
    assert.deepEqual(tursoCalls, [
      tursoShowUrlArgv('procureflow-acme'),
      tursoTokensCreateArgv('procureflow-acme'),
      tursoShowUrlArgv('procureflow-acme-preview'),
      tursoTokensCreateArgv('procureflow-acme-preview')
    ]);
    const added = stdinValues.filter((s) => s.args[1] === 'add');
    const stdinFor = (key, target) => added.find((s) => s.args[2] === key && s.args[3] === target).data;
    const prodSession = stdinFor('SESSION_SECRET', 'production');
    const previewSession = stdinFor('SESSION_SECRET', 'preview');
    assert.notEqual(prodSession, previewSession);
    assert.ok(prodSession.length >= 32);
    assert.ok(previewSession.length >= 32);
    assert.notEqual(stdinFor('TURSO_AUTH_TOKEN', 'production'), stdinFor('TURSO_PREVIEW_AUTH_TOKEN', 'preview'));
    assert.notEqual(stdinFor('TURSO_DATABASE_URL', 'production'), stdinFor('TURSO_PREVIEW_DATABASE_URL', 'preview'));
    assert.equal(stdinFor(TENANT_ENV_KEY, 'production'), 'acme');
    assert.equal(stdinFor(TENANT_ENV_KEY, 'preview'), 'acme');
    for (const row of added) {
      const secret = row.args[2] !== TENANT_ENV_KEY;
      assert.equal(row.args.includes('--sensitive'), secret, row.args.join(' '));
      assert.equal(row.args.includes('--force'), false);
    }
    assert.equal(stdout.text.includes(prodSession), false);
    assert.equal(stdout.text.includes(previewSession), false);
    assert.equal(stdout.text.includes(PREVIEW_TOKEN), false);
    assert.equal(stderr.text.includes(PREVIEW_TOKEN), false);
  });

  test('refuses --apply together with --dry-run', async () => {
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply', '--dry-run'],
      env: readyEnv(),
      stdout: captureStreams().stdout,
      stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /not both/);
  });

  test('--seed is refused', async () => {
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--seed'],
      env: readyEnv(),
      stdout: captureStreams().stdout,
      stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /never seeds/);
  });

  test('dry-run prints Production+Preview checklist and commands without writing', async () => {
    const calls = [];
    const env = readyEnv();
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme'],
      env,
      cwd: '/tmp/unlinked-acme',
      stdout,
      stderr,
      existsSync: () => false,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env' && args[1] === 'ls') return fakeChild({ stdout: 'No Environment Variables found\n' });
        return fakeChild({ exitCode: 1, stderr: 'unexpected\n' });
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls.some((args) => args.includes('--force') || (args[0] === 'env' && args[1] === 'add') || args[0] === 'redeploy' || args[0] === 'deploy'), false);
    assert.match(stdout.text, /dry-run — no Vercel mutation/);
    assert.match(stdout.text, /Customer slug:  acme/);
    assert.match(stdout.text, /Project name:   procureflow-acme/);
    assert.match(stdout.text, /https:\/\/procureflow-acme\.vercel\.app/);
    assert.match(stdout.text, /Set TURSO_DATABASE_URL on production/);
    assert.doesNotMatch(stdout.text, /Set TURSO_DATABASE_URL on preview/);
    assert.match(stdout.text, /Set TURSO_AUTH_TOKEN on production/);
    assert.doesNotMatch(stdout.text, /Set TURSO_AUTH_TOKEN on preview/);
    assert.match(stdout.text, /Set SESSION_SECRET on production/);
    assert.match(stdout.text, /Set SESSION_SECRET on preview/);
    assert.match(stdout.text, /not the production secret/);
    assert.match(stdout.text, /PROCUREFLOW_TENANT=acme on production/);
    assert.match(stdout.text, /PROCUREFLOW_TENANT=acme on preview/);
    assert.match(stdout.text, /Leave DEMO_PERSONA_SWITCHER unset/);
    assert.match(stdout.text, /printf '%s' "\$TURSO_AUTH_TOKEN or turso db tokens create procureflow-acme" \| vercel env add TURSO_AUTH_TOKEN production --yes --sensitive/);
    assert.match(stdout.text, /--sensitive/);
    assert.doesNotMatch(stdout.text, /--force/);
    assert.doesNotMatch(stdout.text, /\$SESSION_SECRET" \| vercel env add SESSION_SECRET preview/);
    assert.match(stdout.text, /left untouched/);
    assert.match(stdout.text, /vercel env ls production/);
    assert.match(stdout.text, /vercel project add procureflow-acme/);
    assert.match(stdout.text, /vercel link --yes --project procureflow-acme/);
    assert.match(stdout.text, /does not connect GitHub/);
    assert.match(stdout.text, /vercel redeploy <latest-production-deployment> --yes/);
    assert.match(stdout.text, /vercel inspect <new-deployment-url-or-id> --json/);
    assert.match(stdout.text, /VERCEL_READY_TIMEOUT_MS/);
    assert.match(stdout.text, /waits for Production Ready|until readyState is READY/);
    assert.match(stdout.text, /Dry-run reads env names only and does not write/);
    assert.match(stdout.text, /npm run vercel:customer -- --slug acme --apply/);
    assert.match(stdout.text, /BASE_URL=https:\/\/procureflow-acme\.vercel\.app npm run smoke/);
    assert.doesNotMatch(stdout.text, /tok_test_secret_value/);
    assert.equal(stdout.text.includes(env.SESSION_SECRET), false);
    assert.match(stdout.text, /libsql:\/\/procureflow-acme\.turso\.io/);
  });

  test('--project overrides the default name in dry-run', async () => {
    const { stdout } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--project', 'pf-acme-prod'],
      env: readyEnv(),
      stdout,
      stderr: captureStreams().stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(code, 0);
    assert.match(stdout.text, /Project name:   pf-acme-prod/);
    assert.match(stdout.text, /https:\/\/pf-acme-prod\.vercel\.app/);
  });

  test('--apply fails clearly when Vercel CLI is missing', async () => {
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp',
      stdout: captureStreams().stdout,
      stderr,
      existsSync: () => true,
      spawnFn() {
        return fakeChild({ errorCode: 'ENOENT' });
      }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /Vercel CLI was not found/);
    assert.match(stderr.text, /vercel login/);
  });

  test('--apply fails clearly when not logged in', async () => {
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp',
      stdout: captureStreams().stdout,
      stderr,
      existsSync: () => true,
      spawnFn(_cmd, args) {
        if (args[0] === 'whoami') {
          return fakeChild({ exitCode: 1, stderr: 'No existing credentials found' });
        }
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /not logged in/);
    assert.match(stderr.text, /vercel login/);
  });

  test('--apply when unlinked runs project add then link before env', async () => {
    const env = readyEnv();
    const calls = [];
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      cwd: '/tmp/unlinked-acme',
      stdout,
      stderr,
      existsSync: () => false,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'project' && args[1] === 'add') {
          return fakeChild({ stdout: 'Success! Project procureflow-acme added\n' });
        }
        if (args[0] === 'link') return fakeChild({ stdout: 'Linked\n' });
        if (args[0] === 'env') return fakeChild({ stdout: `Created ${args[2]}\n` });
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{ uid: 'dpl_acme123', url: 'procureflow-acme.vercel.app' }])
          });
        }
        if (args[0] === 'redeploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.deepEqual(calls[0], ['whoami']);
    assert.deepEqual(calls[1], projectAddArgv('procureflow-acme'));
    assert.deepEqual(calls[2], projectLinkArgv('procureflow-acme'));
    const envIndex = calls.findIndex((args) => args[0] === 'env');
    assert.ok(envIndex > 2);
    assert.equal(
      calls.filter((args) => args[0] === 'env' && args[1] === 'add').length,
      CUSTOMER_ENV_BINDINGS.length
    );
    assert.equal(calls.filter((args) => args[0] === 'env' && args[1] === 'ls').length, 2);
    assert.equal(calls.some((args) => args.includes('--force')), false);
    assert.match(stdout.text, /Ensuring Vercel project procureflow-acme/);
    assert.match(stdout.text, /Linking this directory/);
    assert.equal(stdout.text.includes(env.TURSO_AUTH_TOKEN), false);
    assert.equal(calls.some((args) => args.includes(env.TURSO_AUTH_TOKEN)), false);
  });

  test('--apply reuses a project when project add reports it already exists', async () => {
    const calls = [];
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/unlinked-acme',
      stdout,
      stderr,
      existsSync: () => false,
      spawnFn(_command, args) {
        calls.push(args[0] === 'project' ? args.slice(0, 2).join(' ') : args[0]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'project') {
          return fakeChild({ exitCode: 1, stderr: 'Error: Project already exists (409)\n' });
        }
        if (args[0] === 'link') return fakeChild({ stdout: 'Linked\n' });
        if (args[0] === 'env') return fakeChild();
        if (args[0] === 'ls') return fakeChild({ stdout: 'No deployments found.\n' });
        if (args[0] === 'deploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls.includes('link'), true);
    assert.equal(calls.includes('inspect'), true);
    assert.match(stdout.text, /already exists — reusing it/);
  });

  test('--apply fails closed when linked to a different project', async () => {
    const link = linkedProjectFs('procureflow-other');
    const calls = [];
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-other',
      stdout: captureStreams().stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 1);
    assert.deepEqual(calls, [['whoami']]);
    assert.match(stderr.text, /procureflow-other/);
    assert.match(stderr.text, /procureflow-acme/);
    assert.match(stderr.text, /Refusing to retarget/);
    assert.doesNotMatch(stderr.text, /tok_test_secret_value/);
  });

  test('--apply upserts Production+Preview env, redeploys, and never prints secrets', async () => {
    const env = readyEnv();
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(command, args, options) {
        calls.push({ command, args, cwd: options.cwd });
        const onStdin = (data) => stdinValues.push({ args: [...args], data: String(data) });
        const turso = answerTurso(args, { onStdin });
        if (turso) return turso;
        if (args[0] === 'whoami') {
          return fakeChild({ stdout: 'operator\n', onStdin });
        }
        if (args[0] === 'env' && args[1] === 'ls') {
          return fakeChild({ stdout: 'No Environment Variables found\n', onStdin });
        }
        if (args[0] === 'env' && args[1] === 'add') {
          return fakeChild({ stdout: `Created ${args[2]}\n`, onStdin });
        }
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{
              uid: 'dpl_acme123',
              url: 'procureflow-acme.vercel.app'
            }]),
            onStdin
          });
        }
        if (args[0] === 'redeploy') {
          return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n', onStdin });
        }
        if (args[0] === 'inspect') {
          return fakeChild({ stdout: inspectJson('READY'), onStdin });
        }
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls[0].command, 'vercel');
    assert.deepEqual(calls[0].args, ['whoami']);
    assert.equal(calls.some((c) => c.args[0] === 'project' || c.args[0] === 'link'), false);
    assert.match(stdout.text, /Already linked to procureflow-acme — skipping project add and link/);
    const envCalls = calls.filter((c) => c.args[0] === 'env' && c.args[1] === 'add');
    assert.equal(envCalls.length, CUSTOMER_ENV_BINDINGS.length);
    assert.deepEqual(
      envCalls.map((c) => c.args),
      CUSTOMER_ENV_BINDINGS.map((binding) => envAddArgv(binding.key, binding.target, {
        sensitive: binding.sensitive
      }))
    );
    assert.equal(envCalls.some((c) => c.args.includes('--force')), false);
    assert.equal(
      envCalls.filter((c) => c.args[2] !== TENANT_ENV_KEY).every((c) => c.args.includes('--sensitive')),
      true
    );
    assert.equal(
      envCalls.filter((c) => c.args[2] === TENANT_ENV_KEY).every((c) => !c.args.includes('--sensitive')),
      true
    );
    assert.deepEqual(
      calls.filter((c) => c.args[0] === 'env' && c.args[1] === 'ls').map((c) => c.args),
      [envLsArgv('production'), envLsArgv('preview')]
    );
    const addedStdin = stdinValues.filter((s) => s.args[1] === 'add');
    const stdinFor = (key, target) => addedStdin.find((s) => s.args[2] === key && s.args[3] === target).data;
    assert.equal(stdinFor('TURSO_DATABASE_URL', 'production'), env.TURSO_DATABASE_URL);
    assert.equal(stdinFor('TURSO_AUTH_TOKEN', 'production'), env.TURSO_AUTH_TOKEN);
    assert.equal(stdinFor('SESSION_SECRET', 'production'), env.SESSION_SECRET);
    assert.equal(stdinFor(TENANT_ENV_KEY, 'production'), 'acme');
    assert.equal(stdinFor(TENANT_ENV_KEY, 'preview'), 'acme');
    assert.equal(stdinFor('TURSO_PREVIEW_DATABASE_URL', 'preview'), 'libsql://procureflow-acme-preview.turso.io');
    assert.equal(stdinFor('TURSO_PREVIEW_AUTH_TOKEN', 'preview'), PREVIEW_TOKEN);
    const previewSession = stdinFor('SESSION_SECRET', 'preview');
    assert.notEqual(previewSession, env.SESSION_SECRET);
    assert.ok(previewSession.length >= 32);
    assert.equal(addedStdin.some((s) => s.args[2] === 'TURSO_DATABASE_URL' && s.args[3] === 'preview'), false);
    assert.equal(addedStdin.some((s) => s.args[2] === 'TURSO_AUTH_TOKEN' && s.args[3] === 'preview'), false);
    assert.equal(stdout.text.includes(previewSession), false);
    assert.equal(stdout.text.includes(PREVIEW_TOKEN), false);
    const ls = calls.find((c) => c.args[0] === 'ls');
    assert.deepEqual(ls.args, ['ls', '--environment', 'production']);
    const redeploy = calls.find((c) => c.args[0] === 'redeploy');
    assert.deepEqual(redeploy.args, ['redeploy', 'dpl_acme123', '--yes']);
    const inspect = calls.find((c) => c.args[0] === 'inspect');
    assert.ok(calls.indexOf(inspect) > calls.indexOf(redeploy));
    assert.deepEqual(inspect.args, [
      'inspect',
      'https://procureflow-acme-abc123.vercel.app',
      '--json'
    ]);
    assert.match(stdout.text, /Production deployment https:\/\/procureflow-acme-abc123\.vercel\.app is Ready/);
    assert.match(stdout.text, /Production:\s+Ready/);
    assert.equal(calls.some((c) => c.args.includes('seed') || c.args[0] === 'deploy'), false);
    assert.match(stdout.text, /Production and Preview env set/);
    assert.match(stdout.text, /DEMO_PERSONA_SWITCHER left unset/);
    assert.match(stdout.text, /BASE_URL=https:\/\/procureflow-acme\.vercel\.app npm run smoke/);
    assert.match(stdout.text, /provision:customer/);
    assert.doesNotMatch(stdout.text, /tok_test_secret_value/);
    assert.equal(stdout.text.includes(env.SESSION_SECRET), false);
    assert.doesNotMatch(stderr.text, /tok_test_secret_value/);
    for (const call of calls) {
      assert.equal(call.args.includes(env.TURSO_AUTH_TOKEN), false);
      assert.equal(call.args.includes(env.SESSION_SECRET), false);
    }
  });

  test('--apply falls back to vercel deploy --prod when no production deployment exists', async () => {
    const calls = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(_command, args) {
        calls.push(args[0]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env') return fakeChild();
        if (args[0] === 'ls') return fakeChild({ stdout: 'No deployments found.\n' });
        if (args[0] === 'deploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls.includes('redeploy'), false);
    assert.equal(calls.includes('deploy'), true);
    assert.ok(calls.indexOf('inspect') > calls.indexOf('deploy'));
    assert.match(stdout.text, /No production deployment found/);
  });

  test('--apply inspects a link that has no projectName and skips when it matches', async () => {
    const calls = [];
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-legacy',
      stdout,
      stderr,
      existsSync: (file) => String(file).endsWith(`${path.sep}.vercel${path.sep}project.json`),
      readFileSync: () => JSON.stringify({ projectId: 'prj_legacy', orgId: 'team_legacy' }),
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'project' && args[1] === 'inspect') {
          return fakeChild({ stdout: JSON.stringify({ id: 'prj_legacy', name: 'procureflow-acme' }) });
        }
        if (args[0] === 'env') return fakeChild();
        if (args[0] === 'ls') return fakeChild({ stdout: 'No deployments found.\n' });
        if (args[0] === 'deploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.deepEqual(
      calls.find((args) => args[0] === 'project'),
      ['project', 'inspect', '--json']
    );
    assert.equal(calls.some((args) => args[0] === 'link' || (args[0] === 'project' && args[1] === 'add')), false);
    assert.match(stdout.text, /skipping project add and link/);
  });

  test('--apply fails closed when inspect shows a different linked project', async () => {
    const calls = [];
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-legacy',
      stdout: captureStreams().stdout,
      stderr,
      existsSync: (file) => String(file).endsWith(`${path.sep}.vercel${path.sep}project.json`),
      readFileSync: () => JSON.stringify({ projectId: 'prj_legacy', orgId: 'team_legacy' }),
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'project' && args[1] === 'inspect') {
          return fakeChild({ stdout: JSON.stringify({ id: 'prj_legacy', name: 'procureflow-other' }) });
        }
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 1);
    assert.equal(calls.some((args) => args[0] === 'link' || args[0] === 'env' || (args[1] === 'add')), false);
    assert.match(stderr.text, /Refusing to retarget/);
    assert.match(stderr.text, /procureflow-other/);
  });

  test('--apply does not link when project add fails for a reason other than already exists', async () => {
    const calls = [];
    const { stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/unlinked-acme',
      stdout: captureStreams().stdout,
      stderr,
      existsSync: () => false,
      spawnFn(_command, args) {
        calls.push(args[0]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'project') return fakeChild({ exitCode: 1, stderr: 'Not authorized\n' });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 1);
    assert.deepEqual(calls, ['whoami', 'project']);
    assert.match(stderr.text, /Failed to create Vercel project/);
    assert.match(stderr.text, /does not connect GitHub/);
  });
});

describe('Production Ready wait', () => {
  test('parseInspectReadyState reads JSON readyState and plain-text status', () => {
    assert.equal(parseInspectReadyState(inspectJson('READY')), 'READY');
    assert.equal(parseInspectReadyState(inspectJson('BUILDING')), 'BUILDING');
    assert.equal(parseInspectReadyState(inspectJson('QUEUED')), 'QUEUED');
    assert.equal(parseInspectReadyState(inspectJson('INITIALIZING')), 'INITIALIZING');
    assert.equal(parseInspectReadyState(inspectJson('ERROR')), 'ERROR');
    assert.equal(parseInspectReadyState(inspectJson('CANCELED')), 'CANCELED');
    assert.equal(parseInspectReadyState('{"readyState":"CANCELLED"}'), 'CANCELED');
    assert.equal(parseInspectReadyState('  status\t● Ready\n  url\thttps://x.vercel.app\n'), 'READY');
    assert.equal(parseInspectReadyState('● Building'), 'BUILDING');
    assert.equal(parseInspectReadyState(''), null);
    assert.equal(parseInspectReadyState('not a deployment'), null);
  });

  test('pickDeploymentRef prefers the new deployment URL over the project alias', () => {
    assert.equal(
      pickDeploymentRef(
        'https://procureflow-acme.vercel.app\nhttps://procureflow-acme-abc123.vercel.app\n',
        { projectName: 'procureflow-acme' }
      ),
      'https://procureflow-acme-abc123.vercel.app'
    );
    assert.equal(
      pickDeploymentRef('https://procureflow-acme.vercel.app\n', { projectName: 'procureflow-acme' }),
      'https://procureflow-acme.vercel.app'
    );
    assert.equal(
      pickDeploymentRef(JSON.stringify({ id: 'dpl_new', url: 'procureflow-acme-abc123.vercel.app' })),
      'https://procureflow-acme-abc123.vercel.app'
    );
    assert.equal(pickDeploymentRef(''), null);
    assert.equal(resolveReadyTimeoutMs({}), DEFAULT_VERCEL_READY_TIMEOUT_MS);
    assert.equal(resolveReadyTimeoutMs({ VERCEL_READY_TIMEOUT_MS: '1000' }), 1000);
    assert.equal(resolveReadyTimeoutMs({ VERCEL_READY_TIMEOUT_MS: 'nope' }), DEFAULT_VERCEL_READY_TIMEOUT_MS);
  });

  test('waitForDeploymentReady returns immediately on READY and does not sleep', async () => {
    let slept = 0;
    const result = await waitForDeploymentReady({
      deploymentRef: 'https://procureflow-acme-abc123.vercel.app',
      timeoutMs: 1000,
      async inspect() {
        return { code: 0, stdout: inspectJson('READY'), stderr: '' };
      },
      async sleep() { slept += 1; }
    });
    assert.equal(result.ok, true);
    assert.equal(result.state, 'READY');
    assert.equal(slept, 0);
  });

  test('waitForDeploymentReady polls Building then Ready without a real delay', async () => {
    const states = ['BUILDING', 'READY'];
    const sleeps = [];
    let clock = 0;
    const result = await waitForDeploymentReady({
      deploymentRef: 'dpl_new',
      timeoutMs: 60_000,
      pollIntervalMs: 5000,
      now: () => clock,
      async sleep(ms) {
        sleeps.push(ms);
        clock += ms;
      },
      async inspect() {
        return { code: 0, stdout: inspectJson(states.shift()), stderr: '' };
      }
    });
    assert.equal(result.ok, true);
    assert.equal(result.state, 'READY');
    assert.deepEqual(sleeps, [5000]);
    assert.equal(clock, 5000);
  });

  test('waitForDeploymentReady fails on ERROR and CANCELED without further polls', async () => {
    for (const state of ['ERROR', 'CANCELED', 'BLOCKED']) {
      let calls = 0;
      let slept = 0;
      const result = await waitForDeploymentReady({
        deploymentRef: 'dpl_new',
        timeoutMs: 60_000,
        async inspect() {
          calls += 1;
          return { code: 1, stdout: inspectJson(state), stderr: 'build failed\n' };
        },
        async sleep() { slept += 1; }
      });
      assert.equal(result.ok, false);
      assert.equal(result.state, state);
      assert.equal(result.timedOut, false);
      assert.equal(calls, 1);
      assert.equal(slept, 0);
    }
  });

  test('waitForDeploymentReady times out while still Building using an injected clock', async () => {
    let clock = 10_000;
    let calls = 0;
    const result = await waitForDeploymentReady({
      deploymentRef: 'https://procureflow-acme-abc123.vercel.app',
      timeoutMs: 1000,
      pollIntervalMs: 5000,
      now: () => clock,
      async sleep(ms) { clock += ms; },
      async inspect() {
        calls += 1;
        return { code: 0, stdout: inspectJson('QUEUED'), stderr: '' };
      }
    });
    assert.equal(result.ok, false);
    assert.equal(result.timedOut, true);
    assert.equal(result.state, 'QUEUED');
    assert.equal(calls, 1);
    assert.equal(clock, 11_000);
  });

  function linkedApplySpawn(states) {
    const queue = [...states];
    const calls = [];
    return {
      calls,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env') return fakeChild();
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{ uid: 'dpl_old', url: 'procureflow-acme-old.vercel.app' }])
          });
        }
        if (args[0] === 'redeploy') {
          return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        }
        if (args[0] === 'inspect') {
          const state = queue.shift() || 'BUILDING';
          return fakeChild({
            exitCode: state === 'ERROR' || state === 'CANCELED' ? 1 : 0,
            stdout: inspectJson(state),
            stderr: state === 'ERROR' ? 'Build failed\n' : ''
          });
        }
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    };
  }

  test('--apply waits through Building and returns only after Ready', async () => {
    const link = linkedProjectFs('procureflow-acme');
    const harness = linkedApplySpawn(['BUILDING', 'INITIALIZING', 'READY']);
    let clock = 0;
    const sleeps = [];
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: { ...readyEnv(), VERCEL_READY_TIMEOUT_MS: '60000' },
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn: harness.spawnFn,
      pollIntervalMs: 1000,
      now: () => clock,
      async sleep(ms) {
        sleeps.push(ms);
        clock += ms;
      }
    });
    assert.equal(code, 0, stderr.text);
    const inspects = harness.calls.filter((args) => args[0] === 'inspect');
    assert.equal(inspects.length, 3);
    assert.deepEqual(inspects[0], [
      'inspect',
      'https://procureflow-acme-abc123.vercel.app',
      '--json'
    ]);
    const redeployAt = harness.calls.findIndex((args) => args[0] === 'redeploy');
    const firstInspect = harness.calls.findIndex((args) => args[0] === 'inspect');
    assert.ok(firstInspect > redeployAt);
    assert.deepEqual(sleeps, [1000, 1000]);
    assert.match(stdout.text, /is Ready/);
    assert.match(stdout.text, /customer env applied/);
    assert.doesNotMatch(stdout.text, /tok_test_secret_value/);
  });

  test('--apply exits non-zero when the deployment is ERROR', async () => {
    const link = linkedProjectFs('procureflow-acme');
    const harness = linkedApplySpawn(['ERROR']);
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn: harness.spawnFn,
      async sleep() { throw new Error('should not sleep on ERROR'); }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /is ERROR/);
    assert.match(stderr.text, /vercel redeploy/);
    assert.match(stderr.text, /Vercel dashboard/);
    assert.match(stderr.text, /Build failed/);
    assert.doesNotMatch(stdout.text, /customer env applied/);
    assert.equal(harness.calls.filter((args) => args[0] === 'inspect').length, 1);
  });

  test('--apply exits non-zero on Ready timeout and names the last state', async () => {
    const link = linkedProjectFs('procureflow-acme');
    const harness = linkedApplySpawn(['BUILDING', 'BUILDING']);
    let clock = 0;
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: { ...readyEnv(), VERCEL_READY_TIMEOUT_MS: '1500' },
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn: harness.spawnFn,
      pollIntervalMs: 5000,
      now: () => clock,
      async sleep(ms) { clock += ms; }
    });
    assert.equal(code, 1);
    assert.match(stderr.text, /Timed out after 2s/);
    assert.match(stderr.text, /last state: BUILDING/);
    assert.match(stderr.text, /vercel inspect/);
    assert.match(stderr.text, /vercel redeploy/);
    assert.match(stderr.text, /Vercel dashboard/);
    assert.doesNotMatch(stdout.text, /customer env applied/);
    assert.equal(harness.calls.filter((args) => args[0] === 'inspect').length, 1);
    assert.doesNotMatch(stderr.text, /tok_test_secret_value/);
  });
});

describe('helpers', () => {
  test('parseDeploymentTarget reads JSON and plain-text vercel.app URLs', () => {
    assert.deepEqual(
      parseDeploymentTarget(JSON.stringify([{ uid: 'dpl_1', url: 'foo.vercel.app' }])),
      { uid: 'dpl_1', url: 'https://foo.vercel.app' }
    );
    assert.equal(
      parseDeploymentTarget('  Age  https://beta-xyz.vercel.app  Ready  Production').url,
      'https://beta-xyz.vercel.app'
    );
    assert.equal(parseDeploymentTarget(''), null);
  });

  test('redactSecrets never leaves the token in operator output', () => {
    const env = readyEnv();
    assert.equal(
      redactSecrets(`token=${env.TURSO_AUTH_TOKEN}`, env),
      'token=$TURSO_AUTH_TOKEN'
    );
  });

  test('formatDryRunReport shape is stable enough for operators to copy', () => {
    const text = formatDryRunReport({
      slug: 'acme',
      projectName: 'procureflow-acme',
      env: readyEnv()
    });
    assert.match(text, /separate Production and Preview secrets/);
    assert.match(text, /PROCUREFLOW_TENANT=acme on preview/);
    assert.match(text, /--sensitive/);
    assert.match(text, /--apply/);
    assert.match(text, /Does not create a Turso database/);
    assert.match(text, /vercel inspect <new-deployment-url-or-id> --json/);
    assert.match(text, /Dry-run reads env names only and does not write/);
  });

  test('readLinkedProject and project-add reuse detection', () => {
    const linked = readLinkedProject('/tmp/customer', {
      existsSync: (file) => String(file).endsWith('project.json'),
      readFileSync: () => JSON.stringify({
        projectId: 'prj_1',
        orgId: 'team_1',
        projectName: 'ProcureFlow-Acme'
      })
    });
    assert.equal(linked.linked, true);
    assert.equal(linked.projectName, 'ProcureFlow-Acme');
    assert.equal(readLinkedProject('/tmp/missing', { existsSync: () => false }).linked, false);
    assert.equal(projectAddOk({ code: 0, stdout: '', stderr: '' }), true);
    assert.equal(projectAddOk({ code: 1, stdout: '', stderr: 'Project already exists' }), true);
    assert.equal(projectAddOk({ code: 1, stdout: '', stderr: 'Not authorized' }), false);
    assert.equal(parseProjectInspectName('{"name":"procureflow-acme"}'), 'procureflow-acme');
    assert.deepEqual(projectAddArgv('procureflow-acme'), ['project', 'add', 'procureflow-acme']);
    assert.deepEqual(projectLinkArgv('procureflow-acme'), ['link', '--yes', '--project', 'procureflow-acme']);
  });

  test('--apply leaves an already-present key untouched and does not pass --force', async () => {
    const env = readyEnv();
    const calls = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const listed = {
      production: [
        { key: 'TURSO_DATABASE_URL', value: env.TURSO_DATABASE_URL },
        { key: 'SESSION_SECRET', value: env.SESSION_SECRET }
      ],
      preview: [
        { key: 'TURSO_PREVIEW_AUTH_TOKEN', value: 'already-there' }
      ]
    };
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env' && args[1] === 'ls') {
          return fakeChild({ stdout: JSON.stringify(listed[args[2]] || []) });
        }
        if (args[0] === 'env' && args[1] === 'add') return fakeChild({ stdout: 'Created\n' });
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{ uid: 'dpl_acme123', url: 'procureflow-acme.vercel.app' }])
          });
        }
        if (args[0] === 'redeploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    const adds = calls.filter((args) => args[1] === 'add');
    assert.deepEqual(adds, [
      ['env', 'add', 'TURSO_AUTH_TOKEN', 'production', '--yes', '--sensitive'],
      ['env', 'add', 'PORTAL_TOKEN_SECRET', 'production', '--yes', '--sensitive'],
      ['env', 'add', 'CRON_SECRET', 'production', '--yes', '--sensitive'],
      ['env', 'add', 'WEBHOOK_SIGNING_SECRET', 'production', '--yes', '--sensitive'],
      ['env', 'add', TENANT_ENV_KEY, 'production', '--yes'],
      ['env', 'add', 'TURSO_PREVIEW_DATABASE_URL', 'preview', '--yes', '--sensitive'],
      ['env', 'add', 'SESSION_SECRET', 'preview', '--yes', '--sensitive'],
      ['env', 'add', 'PORTAL_TOKEN_SECRET', 'preview', '--yes', '--sensitive'],
      ['env', 'add', 'CRON_SECRET', 'preview', '--yes', '--sensitive'],
      ['env', 'add', 'WEBHOOK_SIGNING_SECRET', 'preview', '--yes', '--sensitive'],
      ['env', 'add', TENANT_ENV_KEY, 'preview', '--yes']
    ]);
    assert.equal(adds.some((args) => args.includes('--force')), false);
    assert.match(stdout.text, /TURSO_DATABASE_URL is already set on production — left untouched/);
    assert.match(stdout.text, /SESSION_SECRET is already set on production — left untouched/);
    assert.match(stdout.text, /TURSO_PREVIEW_AUTH_TOKEN is already set on preview — left untouched/);
    assert.match(stdout.text, /The value was not read/);
    assert.equal(stdout.text.includes(env.TURSO_AUTH_TOKEN), false);
    assert.equal(stdout.text.includes(env.SESSION_SECRET), false);
    assert.equal(stderr.text.includes(env.TURSO_DATABASE_URL), false);
    assert.equal(calls.some((args) => args.includes(env.TURSO_AUTH_TOKEN)), false);
  });

  test('--db selects the Turso database the shell URL must name', async () => {
    const customUrl = 'libsql://pf-acme-prod-org.aws-eu-west-1.turso.io';
    const token = 'custom-db-token-do-not-print';
    const env = {
      TURSO_DATABASE_URL: customUrl,
      TURSO_AUTH_TOKEN: token,
      SESSION_SECRET: 'f'.repeat(64),
      PROCUREFLOW_SECRET_SLUG: 'acme'
    };
    let spawned = false;
    const accepted = captureStreams();
    const ok = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--db', 'pf-acme-prod'],
      env,
      stdout: accepted.stdout,
      stderr: accepted.stderr,
      spawnFn() {
        spawned = true;
        throw new Error('should not spawn');
      }
    });
    assert.equal(ok, 0, accepted.stderr.text);
    assert.equal(accepted.stdout.text.includes(token), false);
    assert.equal(accepted.stderr.text.includes(token), false);

    spawned = false;
    const refused = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      stdout: refused.stdout,
      stderr: refused.stderr,
      spawnFn() {
        spawned = true;
        throw new Error('should not spawn');
      }
    });
    assert.notEqual(code, 0);
    assert.equal(spawned, false);
    assert.match(refused.stderr.text, /TURSO_DATABASE_URL/);
    assert.match(refused.stderr.text, /pf-acme-prod/);
    assert.match(refused.stderr.text, /slug acme/);
    assert.equal(refused.stderr.text.includes(token), false);
    assert.equal(refused.stderr.text.includes(customUrl), false);

    const invalid = captureStreams();
    const bad = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--db', 'Not A Name', '--apply'],
      env: readyEnv(),
      stdout: invalid.stdout,
      stderr: invalid.stderr,
      spawnFn() { throw new Error('should not spawn'); }
    });
    assert.equal(bad, 1);
    assert.match(invalid.stderr.text, /Invalid --db/);
  });

  test('--rotate is the only path that puts --force on vercel env add', async () => {
    const env = readyEnv();
    const calls = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply', '--rotate'],
      env,
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'db') return answerTurso(args);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env' && args[1] === 'ls') {
          throw new Error('env ls should not run when --rotate overwrites');
        }
        if (args[0] === 'env' && args[1] === 'add') return fakeChild({ stdout: 'Updated\n' });
        if (args[0] === 'ls') {
          return fakeChild({
            stdout: JSON.stringify([{ uid: 'dpl_acme123', url: 'procureflow-acme.vercel.app' }])
          });
        }
        if (args[0] === 'redeploy') return fakeChild({ stdout: 'https://procureflow-acme-abc123.vercel.app\n' });
        if (args[0] === 'inspect') return fakeChild({ stdout: inspectJson('READY') });
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 0, stderr.text);
    const adds = calls.filter((args) => args[1] === 'add');
    assert.equal(adds.length, CUSTOMER_ENV_BINDINGS.length);
    assert.equal(adds.every((args) => args.includes('--force')), true);
    assert.equal(
      adds.filter((args) => args[2] !== TENANT_ENV_KEY).every((args) => args.includes('--sensitive')),
      true
    );
    assert.equal(
      adds.filter((args) => args[2] === TENANT_ENV_KEY).every((args) => !args.includes('--sensitive')),
      true
    );
    assert.equal(calls.some((args) => args[0] === 'env' && args[1] === 'ls'), false);
    assert.equal(stdout.text.includes(env.TURSO_AUTH_TOKEN), false);
    assert.equal(stdout.text.includes(env.SESSION_SECRET), false);
    assert.equal(stdout.text.includes(PREVIEW_TOKEN), false);
  });

  test('--apply refuses to add when env name listing fails and does not print values', async () => {
    const env = readyEnv();
    const calls = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env,
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn(_command, args) {
        calls.push([...args]);
        if (args[0] === 'whoami') return fakeChild({ stdout: 'operator\n' });
        if (args[0] === 'env' && args[1] === 'ls') {
          return fakeChild({
            exitCode: 1,
            stderr: `listing failed ${env.TURSO_AUTH_TOKEN}`
          });
        }
        throw new Error(`unexpected spawn ${args.join(' ')}`);
      }
    });
    assert.equal(code, 1);
    assert.equal(calls.some((args) => args[1] === 'add'), false);
    assert.match(stderr.text, /Refusing to add or overwrite/);
    assert.match(stderr.text, /Values were not read/);
    assert.equal(stderr.text.includes(env.TURSO_AUTH_TOKEN), false);
    assert.equal(stdout.text.includes(env.SESSION_SECRET), false);
  });

  test('runProcess maps ENOENT to exit 127', async () => {
    const result = await runProcess('vercel', ['whoami'], {
      spawnFn() {
        const err = new Error('not found');
        err.code = 'ENOENT';
        throw err;
      }
    });
    assert.equal(result.code, 127);
  });
});

describe('per-environment secret assignment', () => {
  test('mints a preview SESSION_SECRET that is not the production secret', () => {
    let n = 0;
    const minted = mintSessionSecrets({
      productionExisting: 'a'.repeat(32),
      randomBytesFn(size) {
        n += 1;
        return Buffer.alloc(size, n);
      }
    });
    assert.equal(minted.ok, true);
    assert.equal(minted.production, 'a'.repeat(32));
    assert.notEqual(minted.preview, minted.production);
    assert.ok(minted.preview.length >= 32);
    const both = mintSessionSecrets({
      randomBytesFn(size) {
        n += 1;
        return Buffer.alloc(size, 10 + n);
      }
    });
    assert.equal(both.ok, true);
    assert.notEqual(both.production, both.preview);
    assert.ok(both.production.length >= 32);
    assert.ok(both.preview.length >= 32);
  });

  test('refuses a preview token or URL that repeats production', () => {
    const base = {
      slug: 'acme',
      productionUrl: 'libsql://procureflow-acme.turso.io',
      productionToken: 'production-token-value-xxxx',
      previewUrl: 'libsql://procureflow-acme-preview.turso.io',
      previewToken: 'preview-token-value-yyyy',
      productionSession: 'p'.repeat(32),
      previewSession: 'q'.repeat(32),
      productionPortal: 'r'.repeat(32),
      previewPortal: 's'.repeat(32),
      productionCron: 't'.repeat(32),
      previewCron: 'u'.repeat(32),
      productionWebhook: 'v'.repeat(32),
      previewWebhook: 'w'.repeat(32)
    };
    const ok = assignPerEnvironmentSecrets(base);
    assert.equal(ok.ok, true);
    assert.equal(ok.bindings.find((b) => b.kind === 'tenant' && b.target === 'production').value, 'acme');
    assert.equal(ok.bindings.find((b) => b.kind === 'tenant' && b.target === 'preview').value, 'acme');
    assert.equal(ok.bindings.filter((b) => b.kind === 'tenant').every((b) => b.sensitive === false), true);
    assert.equal(ok.bindings.filter((b) => b.kind !== 'tenant').every((b) => b.sensitive === true), true);
    const sameToken = assignPerEnvironmentSecrets({ ...base, previewToken: base.productionToken });
    assert.equal(sameToken.ok, false);
    assert.match(sameToken.message, /Preview auth token matches the production auth token/);
    assert.doesNotMatch(sameToken.message, /production-token-value-xxxx/);
    const sameHost = assignPerEnvironmentSecrets({ ...base, previewUrl: base.productionUrl });
    assert.equal(sameHost.ok, false);
    assert.match(sameHost.message, /same host/);
    const sameSession = assignPerEnvironmentSecrets({ ...base, previewSession: base.productionSession });
    assert.equal(sameSession.ok, false);
    assert.match(sameSession.message, /SESSION_SECRET/);
    assert.equal(sameSession.message.includes('p'.repeat(32)), false);
    const samePortal = assignPerEnvironmentSecrets({ ...base, previewPortal: base.productionPortal });
    assert.equal(samePortal.ok, false);
    assert.match(samePortal.message, /PORTAL_TOKEN_SECRET/);
    assert.equal(samePortal.message.includes('r'.repeat(32)), false);
    const portalMatchesSession = assignPerEnvironmentSecrets({
      ...base,
      productionPortal: base.productionSession
    });
    assert.equal(portalMatchesSession.ok, false);
    assert.match(portalMatchesSession.message, /PORTAL_TOKEN_SECRET matches a SESSION_SECRET/);
    assert.equal(portalMatchesSession.message.includes('p'.repeat(32)), false);
  });
});

describe('minted portal, cron, and webhook secrets', () => {
  const APP_KEYS = ['PORTAL_TOKEN_SECRET', 'CRON_SECRET', 'WEBHOOK_SIGNING_SECRET'];

  function stdoutFor(args, listStdout) {
    if (args[0] === 'whoami') return 'operator\n';
    if (args[0] === 'env' && args[1] === 'ls') {
      return listStdout ? listStdout(args[2]) : 'No Environment Variables found\n';
    }
    if (args[0] === 'env' && args[1] === 'add') return `Created ${args.join(' ')}\n`;
    if (args[0] === 'ls') {
      return JSON.stringify([{ uid: 'dpl_acme123', url: 'procureflow-acme.vercel.app' }]);
    }
    if (args[0] === 'redeploy') return 'https://procureflow-acme-abc123.vercel.app\n';
    if (args[0] === 'inspect') return inspectJson('READY');
    throw new Error(`unexpected spawn ${args.join(' ')}`);
  }

  function applySpawn({ calls, stdinValues, listStdout, onDb } = {}) {
    return (command, args) => {
      calls.push({ command, args: [...args] });
      if (args[0] === 'db') {
        if (onDb) return onDb(args);
        return answerTurso(args, {
          onStdin(data) {
            stdinValues.push({ args: [...args], data: String(data || '') });
          }
        });
      }
      if (args[0] === 'env' && args[1] === 'ls' && listStdout === 'forbid') {
        throw new Error('env ls should not run');
      }
      const child = fakeChild({
        stdout: stdoutFor(args, listStdout === 'forbid' ? null : listStdout),
        onStdin(data) {
          const text = data == null ? '' : String(data);
          stdinValues.push({ args: [...args], data: text });
          if (text) {
            child.stdout.emit('data', `stdout-echo ${text}`);
            child.stderr.emit('data', `stderr-echo ${text}`);
          }
        }
      });
      return child;
    };
  }

  function assertSecretAbsent(text, calls, value) {
    assert.equal(text.includes(value), false);
    assert.equal(calls.some((call) => call.args.some((arg) => String(arg).includes(value))), false);
  }

  test('empty shell adds all three keys on both environments, sensitive, distinct, and unprinted', async () => {
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    let draw = 0;
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: {},
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      randomBytesFn(size) {
        draw += 1;
        return Buffer.alloc(size, draw);
      },
      spawnFn: applySpawn({ calls, stdinValues })
    });
    assert.equal(code, 0, stderr.text);
    const added = stdinValues.filter((row) => row.args[1] === 'add');
    const stdinFor = (key, target) => added.find((row) => row.args[2] === key && row.args[3] === target).data;
    const sessions = [
      stdinFor('SESSION_SECRET', 'production'),
      stdinFor('SESSION_SECRET', 'preview')
    ];
    assert.notEqual(sessions[0], sessions[1]);
    const minted = [];
    for (const key of APP_KEYS) {
      for (const target of ['production', 'preview']) {
        const value = stdinFor(key, target);
        const argv = added.find((row) => row.args[2] === key && row.args[3] === target).args;
        assert.ok(value.length >= 32, `${key} ${target}`);
        assert.equal(argv.includes('--sensitive'), true, argv.join(' '));
        assert.equal(argv.includes('--force'), false, argv.join(' '));
        minted.push(value);
      }
      assert.notEqual(stdinFor(key, 'production'), stdinFor(key, 'preview'));
    }
    const unique = new Set([...sessions, ...minted]);
    assert.equal(unique.size, sessions.length + minted.length);
    const echoed = `${stdout.text}\n${stderr.text}`;
    for (const value of unique) {
      assertSecretAbsent(echoed, calls, value);
    }
    assert.match(stdout.text, /\[redacted\]/);
  });

  test('existing portal, cron, and webhook keys are not added without --rotate', async () => {
    const planted = {
      PORTAL_TOKEN_SECRET: 'planted-portal-secret-value-do-not-print-01',
      CRON_SECRET: 'planted-cron-secret-value-do-not-print-012345',
      WEBHOOK_SIGNING_SECRET: 'planted-webhook-secret-value-do-not-print-01'
    };
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: readyEnv(),
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      spawnFn: applySpawn({
        calls,
        stdinValues,
        listStdout(target) {
          return JSON.stringify(APP_KEYS.map((key) => ({
            key,
            value: planted[key],
            target
          })));
        }
      })
    });
    assert.equal(code, 0, stderr.text);
    const adds = calls.filter((call) => call.args[1] === 'add');
    for (const key of APP_KEYS) {
      assert.equal(adds.some((call) => call.args[2] === key), false, key);
    }
    assert.equal(adds.some((call) => call.args.includes('--force')), false);
    const echoed = `${stdout.text}\n${stderr.text}`;
    for (const value of Object.values(planted)) {
      assertSecretAbsent(echoed, calls, value);
    }
    assert.match(stdout.text, /PORTAL_TOKEN_SECRET is already set on production/);
    assert.match(stdout.text, /CRON_SECRET is already set on preview/);
    assert.match(stdout.text, /WEBHOOK_SIGNING_SECRET is already set on production/);
    assert.match(stdout.text, /The value was not read/);
  });

  test('a second apply where every key exists mints and writes nothing', async () => {
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    const namesFor = (target) => JSON.stringify(
      CUSTOMER_ENV_BINDINGS.filter((binding) => binding.target === target).map((binding) => ({
        key: binding.key
      }))
    );
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: {},
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      randomBytesFn() {
        throw new Error('should not mint');
      },
      spawnFn: applySpawn({
        calls,
        stdinValues,
        listStdout: namesFor,
        onDb() {
          throw new Error('should not read Turso');
        }
      })
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(calls.some((call) => call.args[1] === 'add'), false);
    assert.equal(calls.some((call) => call.command === 'turso'), false);
    assert.equal(stdinValues.some((row) => row.args[1] === 'add'), false);
    assert.match(stdout.text, /left untouched/);
  });

  test('--rotate passes --force when replacing the three minted secrets', async () => {
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    let draw = 20;
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply', '--rotate'],
      env: readyEnv(),
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      randomBytesFn(size) {
        draw += 1;
        return Buffer.alloc(size, draw);
      },
      spawnFn: applySpawn({ calls, stdinValues, listStdout: 'forbid' })
    });
    assert.equal(code, 0, stderr.text);
    const added = stdinValues.filter((row) => row.args[1] === 'add');
    const stdinFor = (key, target) => added.find((row) => row.args[2] === key && row.args[3] === target).data;
    const sessions = [
      stdinFor('SESSION_SECRET', 'production'),
      stdinFor('SESSION_SECRET', 'preview')
    ];
    assert.equal(sessions[0], readyEnv().SESSION_SECRET);
    assert.notEqual(sessions[1], sessions[0]);
    const minted = [];
    for (const key of APP_KEYS) {
      for (const target of ['production', 'preview']) {
        const row = added.find((item) => item.args[2] === key && item.args[3] === target);
        assert.ok(row, `${key} ${target}`);
        assert.equal(row.args.includes('--force'), true, row.args.join(' '));
        assert.equal(row.args.includes('--sensitive'), true, row.args.join(' '));
        assert.ok(row.data.length >= 32);
        minted.push(row.data);
      }
      assert.notEqual(stdinFor(key, 'production'), stdinFor(key, 'preview'));
    }
    const echoed = `${stdout.text}\n${stderr.text}`;
    for (const value of minted) assertSecretAbsent(echoed, calls, value);
    assert.equal(calls.some((call) => call.args[0] === 'env' && call.args[1] === 'ls'), false);
    assert.match(stdout.text, /\[redacted\]/);
  });

  test('a shell-set portal, cron, or webhook secret is refused before spawn', async () => {
    const shellValues = {
      PORTAL_TOKEN_SECRET: 'shell-portal-secret-do-not-print-0123456789',
      CRON_SECRET: 'shell-cron-secret-do-not-print-0123456789abcd',
      WEBHOOK_SIGNING_SECRET: 'shell-webhook-secret-do-not-print-0123456789'
    };
    for (const [key, value] of Object.entries(shellValues)) {
      let spawned = false;
      const { stdout, stderr } = captureStreams();
      const code = await runVercelCustomerCli({
        argv: ['--slug', 'acme', '--apply'],
        env: { [key]: value },
        stdout,
        stderr,
        spawnFn() {
          spawned = true;
          throw new Error('should not spawn');
        }
      });
      assert.notEqual(code, 0, key);
      assert.equal(spawned, false, key);
      assert.match(stderr.text, new RegExp(key));
      assert.match(stderr.text, /PROCUREFLOW_SECRET_SLUG is unset, not acme/);
      assert.match(stderr.text, /No Turso or Vercel command was run/);
      assert.equal(stdout.text.includes(value), false, key);
      assert.equal(stderr.text.includes(value), false, key);
    }

    let spawned = false;
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: { ...shellValues, PROCUREFLOW_SECRET_SLUG: 'beta' },
      stdout,
      stderr,
      spawnFn() {
        spawned = true;
        throw new Error('should not spawn');
      }
    });
    assert.notEqual(code, 0);
    assert.equal(spawned, false);
    assert.match(stderr.text, /PORTAL_TOKEN_SECRET/);
    assert.match(stderr.text, /CRON_SECRET/);
    assert.match(stderr.text, /WEBHOOK_SIGNING_SECRET/);
    assert.match(stderr.text, /not acme/);
    for (const value of Object.values(shellValues)) {
      assert.equal(`${stdout.text}\n${stderr.text}`.includes(value), false);
    }
  });

  test('a labeled shell value is not copied onto either environment', async () => {
    const shellValues = {
      PORTAL_TOKEN_SECRET: 'labeled-portal-secret-do-not-copy-0123456789ab',
      CRON_SECRET: 'labeled-cron-secret-do-not-copy-0123456789abcd',
      WEBHOOK_SIGNING_SECRET: 'labeled-webhook-secret-do-not-copy-0123456789'
    };
    const calls = [];
    const stdinValues = [];
    const link = linkedProjectFs('procureflow-acme');
    const { stdout, stderr } = captureStreams();
    let draw = 40;
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme', '--apply'],
      env: { ...shellValues, PROCUREFLOW_SECRET_SLUG: 'acme' },
      cwd: '/tmp/linked-acme',
      stdout,
      stderr,
      existsSync: link.existsSync,
      readFileSync: link.readFileSync,
      randomBytesFn(size) {
        draw += 1;
        return Buffer.alloc(size, draw);
      },
      spawnFn: applySpawn({ calls, stdinValues })
    });
    assert.equal(code, 0, stderr.text);
    const added = stdinValues.filter((row) => row.args[1] === 'add');
    const stdinFor = (key, target) => added.find((row) => row.args[2] === key && row.args[3] === target).data;
    const sessions = [
      stdinFor('SESSION_SECRET', 'production'),
      stdinFor('SESSION_SECRET', 'preview')
    ];
    const echoed = `${stdout.text}\n${stderr.text}`;
    for (const key of APP_KEYS) {
      const production = stdinFor(key, 'production');
      const preview = stdinFor(key, 'preview');
      assert.notEqual(production, shellValues[key]);
      assert.notEqual(preview, shellValues[key]);
      assert.notEqual(production, preview);
      assert.ok(production.length >= 32);
      assert.ok(preview.length >= 32);
      assert.equal(sessions.includes(production), false);
      assert.equal(sessions.includes(preview), false);
      assertSecretAbsent(echoed, calls, production);
      assertSecretAbsent(echoed, calls, preview);
      assertSecretAbsent(echoed, calls, shellValues[key]);
    }
  });

  test('dry-run lists the three keys per environment and never a value', async () => {
    const shellPortal = 'dry-run-portal-secret-must-not-print-0123456789';
    let spawned = false;
    const { stdout, stderr } = captureStreams();
    const code = await runVercelCustomerCli({
      argv: ['--slug', 'acme'],
      env: { ...readyEnv(), PORTAL_TOKEN_SECRET: shellPortal },
      stdout,
      stderr,
      spawnFn() {
        spawned = true;
        throw new Error('should not spawn');
      }
    });
    assert.equal(code, 0, stderr.text);
    assert.equal(spawned, true);
    for (const key of APP_KEYS) {
      for (const target of ['production', 'preview']) {
        assert.match(
          stdout.text,
          new RegExp(`vercel env add ${key} ${target} --yes --sensitive`)
        );
        assert.match(stdout.text, new RegExp(`Set ${key} on ${target}`));
      }
    }
    assert.match(stdout.text, /not taken from the shell/);
    assert.doesNotMatch(stdout.text, /\$PORTAL_TOKEN_SECRET/);
    assert.doesNotMatch(stdout.text, /\$CRON_SECRET/);
    assert.doesNotMatch(stdout.text, /\$WEBHOOK_SIGNING_SECRET/);
    assert.equal(stdout.text.includes(shellPortal), false);
    assert.equal(stderr.text.includes(shellPortal), false);
    assert.equal(stdout.text.includes(readyEnv().SESSION_SECRET), false);
  });
});

describe('npm script and docs pointer', () => {
  test('vercel:customer script is wired in package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['vercel:customer'], 'node server/scripts/vercel-customer.js');
    assert.ok(fs.existsSync(path.join(repoRoot, 'server/scripts/vercel-customer.js')));
    const envExample = fs.readFileSync(path.join(repoRoot, '.env.example'), 'utf8');
    assert.match(envExample, /vercel:customer/);
    const onboarding = fs.readFileSync(path.join(repoRoot, 'docs/CUSTOMER_ONBOARDING.md'), 'utf8');
    assert.match(onboarding, /npm run turso:customer/);
    assert.match(onboarding, /npm run vercel:customer/);
    assert.match(onboarding, /--apply/);
  });
});
