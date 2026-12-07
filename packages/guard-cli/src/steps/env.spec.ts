import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FileAction } from '../plan/actions.js';
import { makeProject } from '../test-support/fixture.js';
import { isGitIgnored, planEnv } from './env.js';

const KEY = 'a'.repeat(64);
const randomKey = () => KEY;

const find = (actions: FileAction[], file: string) => actions.find((a) => a.path.endsWith(file))!;

/** Applies create/update actions the way the orchestrator will. */
async function apply(root: string, actions: FileAction[]) {
  for (const a of actions) if (a.status === 'create' || a.status === 'update') await writeFile(a.path, a.after!);
  return root;
}

describe('.env.example', () => {
  it('is created with the variables for observe', async () => {
    const root = await makeProject({});
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '.env.example');
    expect(a.status).toBe('create');
    expect(a.after).toContain('REDIS_URL=redis://localhost:6379');
    for (const k of ['ENGINE_URL=', 'ENGINE_KEY=', 'PUBLIC_ORIGIN=']) expect(a.after).toContain(k);
    expect(a.after).not.toContain('ACCESS_TOKEN');
    expect(a.after).not.toContain(KEY);
  });

  it('adds the access token variables in full mode', async () => {
    const root = await makeProject({});
    const a = find(await planEnv({ root, mode: 'full', randomKey }), '.env.example');
    for (const k of ['ACCESS_TOKEN_ISSUER=', 'ACCESS_TOKEN_AUDIENCE=', 'ACCESS_TOKEN_JWKS_URL=']) {
      expect(a.after).toContain(k);
    }
  });

  it('appends only the missing variables and keeps the rest untouched', async () => {
    const original = 'PORT=3000\nREDIS_URL=redis://custom:6380\n';
    const root = await makeProject({ '.env.example': original });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '.env.example');
    expect(a.status).toBe('update');
    expect(a.after!.startsWith(original)).toBe(true);
    expect(a.after!.match(/^REDIS_URL=/gm)).toHaveLength(1);
    expect(a.after).toContain('ENGINE_URL=');
  });

  it('does not count a commented variable as present, but does not duplicate it on the next run', async () => {
    const root = await makeProject({ '.env.example': '# ENGINE_URL=old\n' });
    const first = await planEnv({ root, mode: 'observe', randomKey });
    await apply(root, first);
    const second = await planEnv({ root, mode: 'observe', randomKey });
    expect(find(second, '.env.example').status).toBe('skip');
  });

  it('is a no-op when everything is already there (second run)', async () => {
    const root = await makeProject({});
    await apply(root, await planEnv({ root, mode: 'full', randomKey }));
    const again = await planEnv({ root, mode: 'full', randomKey });
    expect(find(again, '.env.example').status).toBe('skip');
  });

  it('adds a newline before appending to a file that does not end with one, and keeps CRLF', async () => {
    const root = await makeProject({ '.env.example': 'A=1\r\nB=2' });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '.env.example');
    expect(a.after).toContain('B=2\r\n');
    expect(a.after!.replace(/\r\n/g, '')).not.toContain('\n');
  });
});

describe('ENGINE_KEY in .env', () => {
  it('is generated, with confirmation, when .env is git-ignored', async () => {
    const root = await makeProject({ '.gitignore': 'node_modules\n.env\n' });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '/.env');
    expect(a.status).toBe('create');
    expect(a.after).toContain(`ENGINE_KEY=${KEY}`);
    expect(a.secret).toBe(true);
    expect(a.confirm).toMatch(/ENGINE_KEY/);
  });

  it('fills an empty ENGINE_KEY line instead of adding another', async () => {
    const root = await makeProject({ '.gitignore': '.env\n', '.env': 'PORT=1\nENGINE_KEY=\nX=2\n' });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '/.env');
    expect(a.status).toBe('update');
    expect(a.after).toBe(`PORT=1\nENGINE_KEY=${KEY}\nX=2\n`);
  });

  it('never overwrites an existing value', async () => {
    const root = await makeProject({ '.gitignore': '.env\n', '.env': 'ENGINE_KEY=keep-me\n' });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '/.env');
    expect(a.status).toBe('skip');
    expect(a.after).toBeUndefined();
  });

  it('refuses to write a secret when .env is not git-ignored', async () => {
    const root = await makeProject({ '.gitignore': 'node_modules\n' });
    const a = find(await planEnv({ root, mode: 'observe', randomKey }), '/.env');
    expect(a.status).toBe('manual');
    expect(a.after).toBeUndefined();
    expect(a.note).toMatch(/\.gitignore/);
  });

  it('refuses when there is no .gitignore at all', async () => {
    const root = await makeProject({});
    expect(find(await planEnv({ root, mode: 'observe', randomKey }), '/.env').status).toBe('manual');
  });

  it('the secret appears nowhere except `after` of the secret action', async () => {
    const root = await makeProject({ '.gitignore': '.env\n' });
    const actions = await planEnv({ root, mode: 'observe', randomKey });
    for (const a of actions) {
      const { after, before, ...visible } = a;
      expect(JSON.stringify(visible)).not.toContain(KEY);
      if (!a.secret) expect(`${after}${before}`).not.toContain(KEY);
    }
  });

  it('is idempotent: after applying, the second plan changes nothing', async () => {
    const root = await makeProject({ '.gitignore': '.env\n' });
    await apply(root, await planEnv({ root, mode: 'observe', randomKey }));
    const again = await planEnv({ root, mode: 'observe', randomKey: () => 'b'.repeat(64) });
    expect(again.every((a) => a.status === 'skip')).toBe(true);
    expect(await readFile(join(root, '.env'), 'utf8')).toContain(KEY);
  });
});

describe('isGitIgnored', () => {
  const check = async (gitignore: string | undefined, file = '.env') =>
    isGitIgnored(await makeProject(gitignore === undefined ? {} : { '.gitignore': gitignore }), file);

  it.each([
    ['.env', true],
    ['/.env', true],
    ['.env*', true],
    ['*.env', true],
    ['.env\n!.env', false],
    ['node_modules\ndist\n', false],
    ['# .env\n', false],
  ])('%j -> %s', async (content, expected) => expect(await check(content)).toBe(expected));

  it('is false without a .gitignore', async () => expect(await check(undefined)).toBe(false));

  it('also reads the .gitignore of the repository root above the project', async () => {
    const root = await makeProject({ '.gitignore': '.env\n', 'apps/api/x': '' });
    await mkdir(join(root, '.git'));
    expect(await isGitIgnored(join(root, 'apps/api'), '.env')).toBe(true);
  });
});
