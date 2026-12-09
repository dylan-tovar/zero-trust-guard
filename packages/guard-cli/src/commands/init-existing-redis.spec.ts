import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { InitOptions } from '../options.js';
import { makeProject, nestProject } from '../test-support/fixture.js';
import { runInit, type InitDeps } from './init.js';

async function run(files: Record<string, string>, over: Partial<InitOptions> = {}, exitCode = 0) {
  const cwd = await makeProject(nestProject(files));
  const out: string[] = [];
  const deps: InitDeps = {
    isTTY: true,
    log: (line) => out.push(line),
    error: (line) => out.push(line),
    confirm: async () => true,
    exec: async () => exitCode,
    randomKey: () => 'k'.repeat(64),
  };
  const code = await runInit({ mode: 'observe', dryRun: false, yes: true, skipInstall: true, cwd, ...over }, deps);
  const read = (path: string) => readFile(join(cwd, path), 'utf8');
  const has = (path: string) => access(join(cwd, path)).then(() => true, () => false);
  return { code, read, has, text: stripVTControlCharacters(out.join('\n')) };
}

const COMPOSE = 'services:\n  redis:\n    image: redis:8-alpine\n';
const HOST_ENV = 'REDIS_HOST=localhost\nREDIS_PORT=6379\nREDIS_PASSWORD=change_me\n';

describe('init: a project that already has Redis', () => {
  it('builds the URL from its REDIS_HOST settings, password included', async () => {
    const r = await run({ '.env.example': HOST_ENV });
    const module = await r.read('src/app.module.ts');
    expect(module).toContain('encodeURIComponent(process.env.REDIS_PASSWORD)');
    expect(module).toContain('process.env.REDIS_HOST');
    expect(await r.read('.env.example')).not.toContain('REDIS_URL');
  });

  it('does not add a second Redis when a compose file runs one', async () => {
    const r = await run({ 'docker-compose.yml': COMPOSE });
    expect(await r.has('docker-compose.zero-trust.yml')).toBe(false);
    expect(r.text).toContain('docker-compose.yml already runs Redis');
    expect(r.text).not.toContain('docker compose -f docker-compose.zero-trust.yml');
  });

  it('still creates one when the project has no Redis', async () => {
    const r = await run({ 'docker-compose.yml': 'services:\n  db:\n    image: postgres:17\n' });
    expect(await r.has('docker-compose.zero-trust.yml')).toBe(true);
    expect(await r.read('src/app.module.ts')).toContain("process.env.REDIS_URL ?? 'redis://localhost:6379'");
  });
});

describe('init: honest messages', () => {
  it('does not claim nothing changed when the package manager fails', async () => {
    const r = await run({}, { skipInstall: false }, 1);
    expect(r.code).toBe(1);
    expect(r.text).not.toContain('No files were changed');
    expect(r.text).toContain('package.json');
    expect(r.text).toContain('git status');
  });

  it('says that no session is scored without sessionId outside full mode', async () => {
    expect((await run({})).text).toContain('sessionId');
  });
});
