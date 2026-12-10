import chalk from 'chalk';
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { FileAction } from '../plan/actions.js';
import { renderPreview } from '../preview.js';
import { renderTemplate } from '../render.js';
import { applyFileActions } from '../steps/apply.js';
import { isGitIgnored } from '../steps/env.js';
import { header, sym } from '../ui.js';

export const COMPOSE_FILE = 'docker-compose.zero-trust.prod.yml';
export const ENV_FILE = '.env.zero-trust';

export interface DeployOptions {
  /** Where the files are written. */
  readonly cwd: string;
  /** Your own Redis. Without it the stack brings one. */
  readonly redisUrl?: string;
  readonly dryRun: boolean;
  readonly registry: string;
  /** Image tag. Defaults to this CLI's version. */
  readonly tag: string;
}

export interface DeployDeps {
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
  readonly randomSecret: () => string;
}

export function defaultDeployDeps(): DeployDeps {
  return {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    // Hex: safe inside a connection URL and in an env file.
    randomSecret: () => randomBytes(32).toString('hex'),
  };
}

const read = (path: string) => readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
  // Only a missing file counts as empty: an unreadable one must never be replaced with new secrets.
  if (error.code === 'ENOENT') return undefined;
  throw error;
});

// Compose also accepts `export NAME=value`.
const lineOf = (name: string) => new RegExp(`^([ \\t]*(?:export[ \\t]+)?)${name}[ \\t]*=(.*)$`, 'm');
const valueOf = (text: string, name: string) => lineOf(name).exec(text)?.[2]?.trim().replace(/^["']|["']$/g, '');
const append = (text: string, lines: readonly string[]) => `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${lines.join('\n')}\n`;

/** Why `url` cannot be the Redis of the containers, or `undefined` when it can. */
function redisProblem(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'it is not a URL';
  }
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') return 'it must start with redis:// or rediss://';
  if (/['\s]/.test(url)) return 'encode quotes and spaces (%27, %20)';
  if (['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    return 'inside a container "localhost" is the container itself; for a Redis on this machine use host.docker.internal';
  }
  return undefined;
}

async function planEnvFile(root: string, current: string | undefined, redisUrl: string | undefined, deps: DeployDeps): Promise<FileAction> {
  let text = current ?? '# Zero-Trust Guard secrets. Keep this file private and back it up: the database password cannot be recovered.\n';
  const added: string[] = [];
  const missing = (name: string) => !valueOf(text, name);
  const set = (name: string, value: string) => {
    text = lineOf(name).test(text) ? text.replace(lineOf(name), (_, prefix: string) => `${prefix}${name}=${value}`) : append(text, [`${name}=${value}`]);
    added.push(name);
  };

  if (missing('ENGINE_KEY')) {
    // `init` writes one in .env; reusing it means the app already has the right key.
    const appKey = valueOf((await read(join(root, '.env'))) ?? '', 'ENGINE_KEY');
    set('ENGINE_KEY', appKey && /^[\w-]{32,}$/.test(appKey) ? appKey : deps.randomSecret());
  }
  if (missing('CONSOLE_KEY')) set('CONSOLE_KEY', deps.randomSecret());
  if (missing('POSTGRES_PASSWORD')) set('POSTGRES_PASSWORD', deps.randomSecret());
  if (redisUrl !== undefined) {
    // Single quotes: Compose would otherwise read a `$` in the password as a variable.
    if (valueOf(text, 'ZTG_REDIS_URL') !== redisUrl) set('ZTG_REDIS_URL', `'${redisUrl}'`);
  } else if (missing('ZTG_REDIS_URL') && missing('REDIS_PASSWORD')) {
    set('REDIS_PASSWORD', deps.randomSecret());
  }

  const base = { id: 'deploy-env', path: join(root, ENV_FILE), secret: true } as const;
  if (added.length === 0) return { ...base, description: 'Secrets', status: 'skip', note: 'every secret is already there; none is changed' };
  return { ...base, description: `Set ${added.join(', ')}`, status: current === undefined ? 'create' : 'update', before: current, after: text };
}

async function planGitignore(root: string): Promise<FileAction> {
  const path = join(root, '.gitignore');
  const base = { id: 'deploy-gitignore', description: `Keep ${ENV_FILE} out of git`, path } as const;
  if (await isGitIgnored(root, ENV_FILE)) return { ...base, status: 'skip', note: `${ENV_FILE} is already ignored` };
  const current = await read(path);
  const after = current === undefined ? `${ENV_FILE}\n` : append(append(current, []), [ENV_FILE]);
  return { ...base, status: current === undefined ? 'create' : 'update', before: current, after };
}

async function planCompose(root: string, options: DeployOptions, bundledRedis: boolean): Promise<FileAction> {
  const path = join(root, COMPOSE_FILE);
  const current = await read(path);
  const after = await renderTemplate('prod-compose.yml.ejs', { registry: options.registry, tag: options.tag, bundledRedis });
  const base = { id: 'deploy-compose', description: `Services, version ${options.tag}`, path } as const;
  if (current === after) return { ...base, status: 'skip', note: 'already up to date' };
  return { ...base, status: current === undefined ? 'create' : 'update', before: current, after };
}

export async function runDeploy(options: DeployOptions, deps: DeployDeps): Promise<number> {
  const root = resolve(options.cwd);
  if (!(await stat(root).then((s) => s.isDirectory(), () => false))) {
    deps.error(`${sym.fail} ${root} is not a folder.`);
    return 1;
  }
  const problem = options.redisUrl === undefined ? undefined : redisProblem(options.redisUrl);
  if (problem) {
    // The URL is not echoed: it may hold a password.
    deps.error(`${sym.fail} --redis-url cannot be used: ${problem}.`);
    return 1;
  }

  const currentEnv = await read(join(root, ENV_FILE));
  // Once an external Redis is chosen, a later run keeps it without being told again.
  const bundledRedis = options.redisUrl === undefined && !valueOf(currentEnv ?? '', 'ZTG_REDIS_URL');
  const upgrade = (await read(join(root, COMPOSE_FILE))) !== undefined;
  // The database keeps the password it was created with: a new one would lock the services out of it.
  if (upgrade && !valueOf(currentEnv ?? '', 'POSTGRES_PASSWORD')) {
    deps.error(`${sym.fail} ${COMPOSE_FILE} is already here, but ${ENV_FILE} with its database password is not.`);
    deps.error(`  Restore ${ENV_FILE} from your backup (or copy it from the server that runs the stack) and run this again.`);
    deps.error(`  Only if this was never started, delete ${COMPOSE_FILE} to begin from scratch.`);
    return 1;
  }
  const actions = [
    // The ignore rule first, so the secrets never exist in a tracked state.
    await planGitignore(root),
    await planEnvFile(root, currentEnv, options.redisUrl, deps),
    await planCompose(root, options, bundledRedis),
  ];

  for (const line of header('deploy')) deps.log(line);
  // The diff matters when something of yours changes; on a first install it is only noise.
  for (const line of renderPreview(root, actions, undefined, upgrade || options.dryRun)) deps.log(line);
  deps.log('');
  if (options.dryRun) {
    deps.log(`  ${sym.info} Dry run: nothing was written.`);
    return 0;
  }
  await applyFileActions(actions);

  const compose = `docker compose -f ${COMPOSE_FILE} --env-file ${ENV_FILE}`;
  deps.log(`  ${chalk.bold(upgrade ? '1. Apply the upgrade' : '1. Start it')}`);
  deps.log(`     ${chalk.cyan(`${compose} up -d --wait`)}`);
  deps.log(`  ${chalk.bold('2. Create your console user')} ${chalk.dim('(first time only)')}`);
  deps.log(`     ${chalk.cyan(`${compose} exec console node scripts/create-operator.ts <name>`)}`);
  deps.log(`  ${chalk.bold('3. Open the console')} ${chalk.cyan('http://localhost:3001')}`);
  deps.log('');
  deps.log(`  ${chalk.bold('Your app needs')} ${chalk.dim(`(values in ${ENV_FILE})`)}`);
  deps.log(`    ENGINE_URL=http://localhost:4000`);
  deps.log(`    ENGINE_KEY=<ENGINE_KEY>`);
  deps.log(bundledRedis ? `    REDIS_URL=redis://:<REDIS_PASSWORD>@localhost:6379` : `    REDIS_URL=<the same Redis you gave with --redis-url>`);
  deps.log('');
  deps.log(`  ${sym.info} HTTPS, backups and upgrades: https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DEPLOY.md`);
  deps.log('');
  return 0;
}
