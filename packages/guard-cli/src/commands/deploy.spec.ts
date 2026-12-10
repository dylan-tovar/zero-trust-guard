import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { makeProject, treeHash } from '../test-support/fixture.js';
import { COMPOSE_FILE, ENV_FILE, runDeploy, type DeployOptions } from './deploy.js';

async function deploy(cwd: string, extra: Partial<DeployOptions> = {}) {
  const out: string[] = [];
  let n = 0;
  const code = await runDeploy(
    { cwd, dryRun: false, registry: 'ghcr.io/dylan-tovar', tag: '9.9.9', ...extra },
    { log: (line) => out.push(line), error: (line) => out.push(line), randomSecret: () => `${++n}`.padStart(64, 'a') },
  );
  return { code, output: stripVTControlCharacters(out.join('\n')) };
}

const read = (root: string, file: string) => readFile(join(root, file), 'utf8');
const variables = (text: string): Record<string, string> =>
  Object.fromEntries([...text.matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1]!, m[2]!]));
const compose = async (root: string) => parse(await read(root, COMPOSE_FILE), { merge: true });

describe('deploy', () => {
  it('writes the compose file and a private env file with different random secrets, and never prints them', async () => {
    const root = await makeProject({});
    const { code, output } = await deploy(root);
    expect(code).toBe(0);
    const env = variables(await read(root, ENV_FILE));
    const secrets = [env.ENGINE_KEY!, env.CONSOLE_KEY!, env.POSTGRES_PASSWORD!, env.REDIS_PASSWORD!];
    expect(new Set(secrets).size).toBe(4);
    for (const secret of secrets) {
      expect(secret.length).toBeGreaterThanOrEqual(32);
      expect(output).not.toContain(secret);
      expect(await read(root, COMPOSE_FILE)).not.toContain(secret);
    }
    expect((await stat(join(root, ENV_FILE))).mode & 0o777).toBe(0o600);
    expect(output).toContain(`docker compose -f ${COMPOSE_FILE} --env-file ${ENV_FILE} up -d --wait`);
    expect(output).toContain('create-operator.ts');
  });

  it('keeps the env file out of git, once', async () => {
    const root = await makeProject({ '.gitignore': 'node_modules\n' });
    await deploy(root);
    await deploy(root);
    expect(await read(root, '.gitignore')).toBe(`node_modules\n\n${ENV_FILE}\n`);
  });

  it('leaves a .gitignore that already covers the env file alone', async () => {
    const root = await makeProject({ '.gitignore': '.env*\n' });
    await deploy(root);
    expect(await read(root, '.gitignore')).toBe('.env*\n');
  });

  it('generates a production stack: pinned images, nothing public, no development keys', async () => {
    const root = await makeProject({});
    await deploy(root);
    const text = await read(root, COMPOSE_FILE);
    const { name, services, volumes } = await compose(root);
    expect(name).toBe('zero-trust-guard-prod');
    expect(Object.keys(services).sort()).toEqual(['console', 'postgres', 'redis', 'risk-engine']);
    expect(services['risk-engine'].image).toBe('ghcr.io/dylan-tovar/ztg-risk-engine:9.9.9');
    expect(services.console.image).toBe('ghcr.io/dylan-tovar/ztg-console:9.9.9');
    expect(text).not.toMatch(/ztg-dev|:latest|CONSOLE_INSECURE_COOKIE|LAB_URL|NODE_ENV: development/);
    expect(services.postgres.ports).toBeUndefined();
    for (const [name, service] of Object.entries<any>(services)) {
      expect(service.restart, name).toBe('unless-stopped');
      expect(service.healthcheck, name).toBeDefined();
      expect(service.logging.options['max-size'], name).toBeDefined();
      for (const port of service.ports ?? []) expect(port, name).toMatch(/^127\.0\.0\.1:/);
    }
    for (const name of ['risk-engine', 'console']) {
      expect(services[name].environment.NODE_ENV).toBe('production');
      expect(services[name].security_opt).toContain('no-new-privileges:true');
      expect(services[name].cap_drop).toEqual(['ALL']);
    }
    // A missing secret stops Compose instead of starting with an empty one.
    expect(services['risk-engine'].environment.ENGINE_KEY).toMatch(/^\$\{ENGINE_KEY:\?/);
    expect(services.redis.command).toEqual(expect.arrayContaining(['--appendonly', 'yes', '--maxmemory-policy', 'noeviction', '--requirepass']));
    expect(Object.keys(volumes).sort()).toEqual(['engine-data', 'postgres-data', 'redis-data']);
  });

  it('reuses the ENGINE_KEY init wrote in .env, so the app already has it', async () => {
    const key = 'f'.repeat(64);
    const root = await makeProject({ '.env': `ENGINE_KEY=${key}\n` });
    await deploy(root);
    expect(variables(await read(root, ENV_FILE)).ENGINE_KEY).toBe(key);
    expect(await read(root, '.env')).toBe(`ENGINE_KEY=${key}\n`);
  });

  it('does not reuse an ENGINE_KEY too short for production', async () => {
    const root = await makeProject({ '.env': 'ENGINE_KEY=short-dev-key\n' });
    await deploy(root);
    expect(variables(await read(root, ENV_FILE)).ENGINE_KEY).toHaveLength(64);
  });

  it('upgrades on a second run without touching any secret', async () => {
    const root = await makeProject({});
    await deploy(root);
    const before = await read(root, ENV_FILE);
    const { code, output } = await deploy(root, { tag: '10.0.0' });
    expect(code).toBe(0);
    expect(await read(root, ENV_FILE)).toBe(before);
    expect((await compose(root)).services.console.image).toBe('ghcr.io/dylan-tovar/ztg-console:10.0.0');
    expect(output).toContain('ztg-console:9.9.9');
  });

  it.each([
    ['the env file is gone', async (root: string) => rm(join(root, ENV_FILE))],
    ['it lost the database password', async (root: string) => writeFile(join(root, ENV_FILE), `ENGINE_KEY=${'k'.repeat(40)}\n`)],
  ])('stops instead of inventing new secrets for an existing install when %s', async (_, lose) => {
    const root = await makeProject({});
    await deploy(root);
    await lose(root);
    const before = await treeHash(root);
    const { code, output } = await deploy(root);
    expect(code).toBe(1);
    expect(await treeHash(root)).toBe(before);
    expect(output).toContain(`Restore ${ENV_FILE}`);
  });

  it('adds only the secrets that are missing', async () => {
    const mine = 'm'.repeat(40);
    const root = await makeProject({ [ENV_FILE]: `ENGINE_KEY=${mine}\n# my note\n` });
    await deploy(root);
    const text = await read(root, ENV_FILE);
    expect(text.startsWith(`ENGINE_KEY=${mine}\n# my note\n`)).toBe(true);
    expect(Object.keys(variables(text)).sort()).toEqual(['CONSOLE_KEY', 'ENGINE_KEY', 'POSTGRES_PASSWORD', 'REDIS_PASSWORD']);
  });

  it('reads lines written with `export`, so it never generates a second value for a secret', async () => {
    const lines = ['ENGINE_KEY', 'CONSOLE_KEY', 'POSTGRES_PASSWORD', 'REDIS_PASSWORD'].map((name) => `export ${name}=${'k'.repeat(40)}`);
    const root = await makeProject({ [ENV_FILE]: `${lines.join('\n')}\n` });
    await deploy(root);
    expect(await read(root, ENV_FILE)).toBe(`${lines.join('\n')}\n`);
  });

  it('uses your own Redis with --redis-url, and remembers it on the next run', async () => {
    const root = await makeProject({});
    const url = 'redis://:p%40ss@redis.internal:6379';
    const first = await deploy(root, { redisUrl: url });
    expect(first.output).not.toContain('p%40ss');
    expect(variables(await read(root, ENV_FILE)).ZTG_REDIS_URL).toBe(`'${url}'`);
    await deploy(root);
    const { services, volumes } = await compose(root);
    expect(services.redis).toBeUndefined();
    expect(volumes['redis-data']).toBeUndefined();
    expect(services['risk-engine'].environment.REDIS_URL).toMatch(/^\$\{ZTG_REDIS_URL:\?/);
    expect(services['risk-engine'].depends_on.redis).toBeUndefined();
  });

  it('replaces the Redis address when a new one is given', async () => {
    const root = await makeProject({});
    await deploy(root, { redisUrl: 'redis://one:6379' });
    await deploy(root, { redisUrl: 'rediss://two:6380' });
    expect(variables(await read(root, ENV_FILE)).ZTG_REDIS_URL).toBe("'rediss://two:6380'");
  });

  it.each(['redis://localhost:6379', 'redis://127.0.0.1:6379', 'http://redis:6379', 'not a url', "redis://a'b@host:6379"])(
    'refuses %s without writing anything',
    async (redisUrl) => {
      const root = await makeProject({});
      const empty = await treeHash(root);
      const { code } = await deploy(root, { redisUrl });
      expect(code).toBe(1);
      expect(await treeHash(root)).toBe(empty);
    },
  );

  it('writes nothing with --dry-run', async () => {
    const root = await makeProject({ '.gitignore': 'node_modules\n' });
    const before = await treeHash(root);
    const { code, output } = await deploy(root, { dryRun: true });
    expect(code).toBe(0);
    expect(await treeHash(root)).toBe(before);
    expect(output).toContain(COMPOSE_FILE);
    expect(output).not.toContain('a'.repeat(40));
  });

  it('fails clearly when the folder does not exist', async () => {
    const root = await makeProject({});
    const { code, output } = await deploy(join(root, 'nope'));
    expect(code).toBe(1);
    expect(output).toContain('not a folder');
  });
});
