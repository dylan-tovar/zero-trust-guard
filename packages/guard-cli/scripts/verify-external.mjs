#!/usr/bin/env node
// End-to-end check (CLI-07): sets up the SDK in a real NestJS project with the built CLI,
// then proves the project compiles, starts and answers, and that `init` is idempotent.
//
//   node scripts/verify-external.mjs                 scaffold a fresh project with the Nest CLI
//   node scripts/verify-external.mjs --project DIR   use a COPY of your own project (never the original)
//   node scripts/verify-external.mjs --mode full     compile-check the full-mode setup (it cannot start without real token settings)
//
// Needs: built SDK and CLI (`pnpm build`), network (npm), and Redis on REDIS_URL (default localhost:6379).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const cliEntry = resolve(here, '../dist/index.js');
const sdkDir = resolve(here, '../../guard-sdk');
const argIndex = process.argv.indexOf('--project');
const userProject = argIndex > -1 ? resolve(process.argv[argIndex + 1]) : undefined;
const modeIndex = process.argv.indexOf('--mode');
const mode = modeIndex > -1 ? process.argv[modeIndex + 1] : 'observe';

const work = mkdtempSync(join(tmpdir(), 'guard-cli-verify-'));
const run = (cmd, args, cwd, opts = {}) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const step = (msg) => console.log(`\n▶ ${msg}`);
const fail = (msg) => {
  console.error(`\n✖ ${msg}`);
  process.exitCode = 1;
};

function treeHash(root) {
  const hash = createHash('sha256');
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (['node_modules', 'dist', '.git'].includes(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (!lstatSync(full).isSymbolicLink()) hash.update(full.slice(root.length)).update(readFileSync(full));
    }
  };
  walk(root);
  return hash.digest('hex');
}

async function waitForHttp(url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const res = await fetch(url);
      return res;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`no answer from ${url} after ${ms} ms`);
}

try {
  step('Packing the SDK');
  const packed = run('pnpm', ['pack', '--pack-destination', work], sdkDir).trim().split('\n').pop();
  const sdkTarball = packed.startsWith('/') ? packed : join(work, packed);

  let project = join(work, 'project');
  if (userProject) {
    step(`Copying ${userProject} (the original is not touched)`);
    cpSync(userProject, project, { recursive: true, filter: (src) => !/(^|\/)(node_modules|dist|\.git)(\/|$)/.test(src.slice(userProject.length)) });
    run('npm', ['install', '--no-audit', '--no-fund'], project, { stdio: 'inherit' });
  } else {
    step('Scaffolding a fresh NestJS project with the Nest CLI');
    run('npx', ['-y', '@nestjs/cli@latest', 'new', 'project', '--package-manager', 'npm', '--skip-git', '--skip-install'], work, { stdio: 'inherit' });
    run('npm', ['install', '--no-audit', '--no-fund'], project, { stdio: 'inherit' });
  }
  // The scaffold's .gitignore already ignores .env; make sure for user projects too.
  if (!existsSync(join(project, '.gitignore'))) writeFileSync(join(project, '.gitignore'), '.env\n');

  step('init --dry-run writes nothing');
  const before = treeHash(project);
  run('node', [cliEntry, 'init', '--mode', mode, '--dry-run', '--cwd', project, '--sdk-spec', sdkTarball], project);
  if (treeHash(project) !== before) fail('--dry-run changed files');
  else console.log('  ok: tree unchanged');

  step('init --yes');
  console.log(run('node', [cliEntry, 'init', '--mode', mode, '--yes', '--cwd', project, '--sdk-spec', sdkTarball], project).replace(/\x1b\[[0-9;]*m/g, ''));
  const pkg = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
  if (!pkg.dependencies?.['@dylantovar/zero-trust-guard']) fail('package.json does not list the SDK');
  else console.log('  ok: package.json lists the SDK');

  step('The project compiles');
  run('npm', ['run', 'build'], project, { stdio: 'inherit' });
  console.log('  ok: build passed');

  if (mode === 'full') {
    console.log('\n  (full mode: compile check only; it needs real issuer, audience and JWKS settings to start)');
  } else {
    step('The project starts and answers in observe mode');
    const port = String(3100 + Math.floor(Math.random() * 500));
    const server = spawn('node', ['dist/main'], { cwd: project, env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = '';
    server.stdout.on('data', (d) => (logs += d));
    server.stderr.on('data', (d) => (logs += d));
    try {
      const res = await waitForHttp(`http://127.0.0.1:${port}/`, 30000);
      if (res.status !== 200) fail(`GET / answered ${res.status}, expected 200`);
      else console.log(`  ok: GET / -> ${res.status}`);
      if (!/loaded in observe mode/.test(logs)) fail('the SDK did not report loading in observe mode');
      else console.log('  ok: SDK loaded in observe mode');
    } finally {
      server.kill('SIGTERM');
    }
  }

  step('A second init changes nothing');
  const afterFirst = treeHash(project);
  const second = run('node', [cliEntry, 'init', '--mode', mode, '--yes', '--cwd', project, '--sdk-spec', sdkTarball], project);
  if (treeHash(project) !== afterFirst) fail('the second run changed files');
  else if (!/Nothing to do/.test(second)) fail('the second run did not report "Nothing to do"');
  else console.log('  ok: tree unchanged, "Nothing to do"');
} catch (error) {
  fail(error instanceof Error ? `${error.message}\n${error.stderr ?? ''}` : String(error));
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(process.exitCode ? '\nFAILED' : '\nAll checks passed.');
