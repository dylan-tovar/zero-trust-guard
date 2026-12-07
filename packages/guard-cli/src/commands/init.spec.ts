import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { InitOptions } from '../options.js';
import { makeProject, nestPackageJson, nestProject, treeHash } from '../test-support/fixture.js';
import { runInit, type InitDeps } from './init.js';

const KEY = 'c'.repeat(64);

function harness(over: Partial<InitDeps> & { answers?: boolean[] } = {}) {
  const out: string[] = [];
  const execCalls: Array<{ command: string; args: string[]; cwd: string; treeAtCall?: string }> = [];
  const prompts: string[] = [];
  const answers = [...(over.answers ?? [])];
  const deps: InitDeps = {
    isTTY: true,
    log: (line) => out.push(line),
    error: (line) => out.push(line),
    confirm: async (message) => {
      prompts.push(message);
      return answers.length > 0 ? answers.shift()! : true;
    },
    exec: async (command, args, cwd) => {
      execCalls.push({ command, args, cwd });
      return 0;
    },
    randomKey: () => KEY,
    ...over,
  };
  return { deps, out, text: () => stripVTControlCharacters(out.join('\n')), execCalls, prompts };
}

const opts = (cwd: string, over: Partial<InitOptions> = {}): InitOptions => ({
  mode: 'observe',
  dryRun: false,
  yes: false,
  skipInstall: false,
  cwd,
  ...over,
});

describe('init: unsupported projects change nothing', () => {
  it('aborts on a folder without @nestjs/core, exit 1, tree untouched', async () => {
    const cwd = await makeProject({ 'package.json': { name: 'x' }, 'src/index.ts': 'x' });
    const before = await treeHash(cwd);
    const h = harness();
    expect(await runInit(opts(cwd, { yes: true }), h.deps)).toBe(1);
    expect(h.text()).toMatch(/@nestjs\/core/);
    expect(await treeHash(cwd)).toBe(before);
    expect(h.execCalls).toHaveLength(0);
  });
});

describe('init: --dry-run', () => {
  it('writes nothing and installs nothing, but shows the plan', async () => {
    const cwd = await makeProject(nestProject());
    const before = await treeHash(cwd);
    const h = harness();
    expect(await runInit(opts(cwd, { dryRun: true }), h.deps)).toBe(0);
    expect(await treeHash(cwd)).toBe(before);
    expect(h.execCalls).toHaveLength(0);
    expect(h.prompts).toHaveLength(0);
    expect(h.text()).toMatch(/Dry run/);
    expect(h.text()).toContain('docker-compose.zero-trust.yml');
    expect(h.text()).toContain('ZeroTrustModule');
  });

  it('never prints the generated secret, in a preview or anywhere', async () => {
    const cwd = await makeProject(nestProject());
    const h = harness();
    await runInit(opts(cwd, { dryRun: true }), h.deps);
    expect(h.text()).not.toContain(KEY);
    expect(h.text()).toMatch(/ENGINE_KEY/);
  });
});

describe('init: applying', () => {
  it('with --yes creates the files, patches the module and installs the SDK first', async () => {
    const cwd = await makeProject(nestProject());
    const h = harness();
    h.deps.exec = async (command, args, dir) => {
      h.execCalls.push({ command, args, cwd: dir, treeAtCall: await treeHash(cwd) });
      return 0;
    };
    const before = await treeHash(cwd);
    expect(await runInit(opts(cwd, { yes: true }), h.deps)).toBe(0);

    expect(h.execCalls).toHaveLength(1);
    expect(h.execCalls[0]).toMatchObject({ command: 'pnpm', args: ['add', '@dylantovar/zero-trust-guard'], cwd });
    expect(h.execCalls[0]!.treeAtCall).toBe(before); // install runs before any file is touched

    expect(await readFile(join(cwd, 'src/app.module.ts'), 'utf8')).toContain('ZeroTrustModule.forRoot({');
    expect(await readFile(join(cwd, '.env.example'), 'utf8')).toContain('REDIS_URL=');
    expect(await readFile(join(cwd, '.env'), 'utf8')).toBe(`ENGINE_KEY=${KEY}\n`);
    expect(await readFile(join(cwd, 'docker-compose.zero-trust.yml'), 'utf8')).toContain('zero-trust-redis');
    expect(h.text()).not.toContain(KEY);
    expect(h.text()).toMatch(/Next steps/);
  });

  it('a second run changes nothing and says so', async () => {
    const cwd = await makeProject(nestProject({ 'package.json': nestPackageJson() }));
    await runInit(opts(cwd, { yes: true, skipInstall: true }), harness().deps);
    const after = await treeHash(cwd);
    const h = harness();
    expect(await runInit(opts(cwd, { yes: true, skipInstall: true }), h.deps)).toBe(0);
    expect(await treeHash(cwd)).toBe(after);
    expect(h.text()).toMatch(/Nothing to do/);
  });

  it('does not reinstall when the SDK is already a dependency', async () => {
    const cwd = await makeProject(
      nestProject({ 'package.json': nestPackageJson({ dependencies: { '@nestjs/core': '^11', '@nestjs/platform-express': '^11', '@dylantovar/zero-trust-guard': '^0.1.0' } }) }),
    );
    const h = harness();
    await runInit(opts(cwd, { yes: true }), h.deps);
    expect(h.execCalls).toHaveLength(0);
  });

  it('--skip-install never runs the package manager', async () => {
    const h = harness();
    await runInit(opts(await makeProject(nestProject()), { yes: true, skipInstall: true }), h.deps);
    expect(h.execCalls).toHaveLength(0);
  });

  it('full mode also installs jose and uses the --sdk-spec given', async () => {
    const h = harness();
    await runInit(opts(await makeProject(nestProject()), { yes: true, mode: 'full', sdkSpec: '/tmp/sdk.tgz' }), h.deps);
    expect(h.execCalls[0]!.args).toEqual(['add', '/tmp/sdk.tgz', 'jose']);
  });

  it('a failed install aborts before touching any file', async () => {
    const cwd = await makeProject(nestProject());
    const before = await treeHash(cwd);
    const h = harness({ exec: async () => 1 });
    expect(await runInit(opts(cwd, { yes: true }), h.deps)).toBe(1);
    expect(await treeHash(cwd)).toBe(before);
    expect(h.text()).toMatch(/install failed/i);
  });

  it('prints the snippet and exits 0 when the module is unusual', async () => {
    const odd = `import { Module } from '@nestjs/common';\nconst m = [];\n@Module({ imports: m })\nexport class AppModule {}\n`;
    const cwd = await makeProject(nestProject({ 'src/app.module.ts': odd }));
    const h = harness();
    expect(await runInit(opts(cwd, { yes: true, skipInstall: true }), h.deps)).toBe(0);
    expect(await readFile(join(cwd, 'src/app.module.ts'), 'utf8')).toBe(odd);
    expect(h.text()).toContain('ZeroTrustModule.forRoot({');
    // The rest still happened.
    expect(await readFile(join(cwd, 'docker-compose.zero-trust.yml'), 'utf8')).toContain('redis');
  });
});

describe('init: confirmation', () => {
  it('asks once for the changes and once for the secret', async () => {
    const h = harness({ answers: [true, true] });
    await runInit(opts(await makeProject(nestProject()), { skipInstall: true }), h.deps);
    expect(h.prompts).toHaveLength(2);
    expect(h.prompts[1]).toMatch(/ENGINE_KEY/);
  });

  it('declining the changes applies nothing', async () => {
    const cwd = await makeProject(nestProject());
    const before = await treeHash(cwd);
    const h = harness({ answers: [false] });
    expect(await runInit(opts(cwd), h.deps)).toBe(0);
    expect(await treeHash(cwd)).toBe(before);
    expect(h.execCalls).toHaveLength(0);
    expect(h.text()).toMatch(/No changes were made/);
  });

  it('declining only the secret applies everything else', async () => {
    const cwd = await makeProject(nestProject());
    const h = harness({ answers: [true, false] });
    await runInit(opts(cwd, { skipInstall: true }), h.deps);
    await expect(readFile(join(cwd, '.env'), 'utf8')).rejects.toThrow();
    expect(await readFile(join(cwd, '.env.example'), 'utf8')).toContain('ENGINE_KEY=');
    expect(h.text()).toMatch(/skipped/i);
  });

  it('without a terminal and without --yes it refuses instead of hanging', async () => {
    const cwd = await makeProject(nestProject());
    const before = await treeHash(cwd);
    const h = harness({ isTTY: false });
    expect(await runInit(opts(cwd), h.deps)).toBe(1);
    expect(h.text()).toMatch(/--yes/);
    expect(await treeHash(cwd)).toBe(before);
    expect(h.prompts).toHaveLength(0);
  });
});

describe('init: safety', () => {
  it('does not write a secret when .env is not git-ignored, and explains why', async () => {
    const cwd = await makeProject(nestProject({ '.gitignore': 'node_modules\n' }));
    const h = harness();
    expect(await runInit(opts(cwd, { yes: true, skipInstall: true }), h.deps)).toBe(0);
    await expect(readFile(join(cwd, '.env'), 'utf8')).rejects.toThrow();
    expect(h.text()).toMatch(/\.gitignore/);
  });

  it('never overwrites an existing compose file', async () => {
    const cwd = await makeProject(nestProject({ 'docker-compose.zero-trust.yml': 'mine: true\n' }));
    await runInit(opts(cwd, { yes: true, skipInstall: true }), harness().deps);
    expect(await readFile(join(cwd, 'docker-compose.zero-trust.yml'), 'utf8')).toBe('mine: true\n');
  });

  it('refuses to write over a file that changed after it was planned', async () => {
    const cwd = await makeProject(nestProject());
    const racing = harness({
      confirm: async () => {
        const { writeFile } = await import('node:fs/promises');
        await writeFile(join(cwd, 'src/app.module.ts'), '// changed while the prompt was open\n');
        return true;
      },
    });
    expect(await runInit(opts(cwd, { skipInstall: true }), racing.deps)).toBe(1);
    expect(await readFile(join(cwd, 'src/app.module.ts'), 'utf8')).toBe('// changed while the prompt was open\n');
    await expect(readFile(join(cwd, 'docker-compose.zero-trust.yml'), 'utf8')).rejects.toThrow(); // nothing partial
  });

  it('works with another package manager', async () => {
    const { 'pnpm-lock.yaml': _pnpm, ...withoutPnpm } = nestProject();
    const cwd = await makeProject({ ...withoutPnpm, 'yarn.lock': '' });
    const h = harness();
    await runInit(opts(cwd, { yes: true }), h.deps);
    expect(h.execCalls[0]).toMatchObject({ command: 'yarn', args: ['add', '@dylantovar/zero-trust-guard'] });
  });
});
