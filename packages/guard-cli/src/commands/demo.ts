import chalk from 'chalk';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { renderTemplate } from '../render.js';
import { CLI_VERSION } from '../version.js';

export const DEFAULT_REGISTRY = 'ghcr.io/dylan-tovar';
export const DEFAULT_DEMO_DIR = join(homedir(), '.zero-trust-guard', 'demo');
export const DEMO_TAG = CLI_VERSION;

const PROJECT = 'zero-trust-guard-demo';
const OPERATOR = 'ana';
const LAB_URL = 'http://localhost:3000/lab';
const CONSOLE_URL = 'http://localhost:3001';

export interface DemoOptions {
  readonly action: 'up' | 'down';
  /** With `down`: also erase the data. */
  readonly wipe: boolean;
  readonly open: boolean;
  /** Where the compose file lives. */
  readonly dir: string;
  readonly registry: string;
  /** Image tag. Defaults to this CLI's version. */
  readonly tag: string;
}

export interface DemoDeps {
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
  /** Runs a command and resolves with its exit code. `input` goes to stdin; `quiet` hides its output. */
  readonly exec: (command: string, args: readonly string[], input?: string, quiet?: boolean) => Promise<number>;
  readonly randomPassword: () => string;
  readonly openUrl: (url: string) => Promise<void>;
}

export function defaultDemoDeps(): DemoDeps {
  const run = (command: string, args: readonly string[], input?: string, quiet = false) =>
    new Promise<number>((resolve) => {
      const child = spawn(command, [...args], {
        stdio: [input === undefined ? 'ignore' : 'pipe', quiet || input !== undefined ? 'ignore' : 'inherit', quiet ? 'ignore' : 'inherit'],
        shell: process.platform === 'win32',
      });
      child.on('error', () => resolve(127));
      child.on('exit', (code) => resolve(code ?? 1));
      if (input !== undefined) child.stdin?.end(input);
    });
  return {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    exec: run,
    // 18 random bytes: 24 characters of base64url, well over the console's 12-character minimum.
    randomPassword: () => randomBytes(18).toString('base64url'),
    openUrl: async (url) => {
      const [command, args]: [string, string[]] =
        process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
      await run(command, args, undefined, true);
    },
  };
}

const composeArgs = (file: string) => ['compose', '-f', file, '-p', PROJECT];
const exists = (path: string) => stat(path).then(() => true, () => false);

export async function runDemo(options: DemoOptions, deps: DemoDeps): Promise<number> {
  const file = join(options.dir, 'docker-compose.yml');
  return options.action === 'down' ? stop(options, file, deps) : start(options, file, deps);
}

async function stop(options: DemoOptions, file: string, deps: DemoDeps): Promise<number> {
  if (!(await exists(file))) {
    deps.log('Nothing to stop: the demo has not been started on this machine.');
    return 0;
  }
  const code = await deps.exec('docker', [...composeArgs(file), 'down', ...(options.wipe ? ['-v'] : [])]);
  if (code !== 0) {
    deps.error(chalk.red('Docker could not stop the demo.'));
    return 1;
  }
  deps.log(options.wipe ? 'Demo stopped and its data erased.' : 'Demo stopped. Its data is kept; run `demo down --wipe` to erase it.');
  return 0;
}

async function start(options: DemoOptions, file: string, deps: DemoDeps): Promise<number> {
  if ((await deps.exec('docker', ['compose', 'version'], undefined, true)) !== 0) {
    deps.error(chalk.red('Docker Compose is required (Docker Desktop, or Docker Engine with the Compose plugin).'));
    deps.error('Install it from https://docs.docker.com/get-docker/ and run this command again.');
    return 1;
  }
  if ((await deps.exec('docker', ['info'], undefined, true)) !== 0) {
    deps.error(chalk.red('Docker is installed but not running. Start Docker Desktop (or the Docker service) and try again.'));
    return 1;
  }

  await mkdir(options.dir, { recursive: true });
  await writeFile(file, await renderTemplate('demo-compose.yml.ejs', { registry: options.registry, tag: options.tag }));
  await writeFile(join(options.dir, 'init.sql'), await renderTemplate('demo-init.sql'));

  deps.log(`Starting the demo (${options.registry}, version ${options.tag}). The first run downloads the images.`);
  if ((await deps.exec('docker', [...composeArgs(file), 'up', '-d', '--wait'])) !== 0) {
    deps.error(chalk.red('The demo did not start or did not become healthy.'));
    deps.error(`Read why with: docker compose -f "${file}" -p ${PROJECT} logs`);
    return 1;
  }

  const password = deps.randomPassword();
  const operator = (extra: string[]) =>
    deps.exec('docker', [...composeArgs(file), 'exec', '-T', 'console', 'node', 'scripts/create-operator.ts', OPERATOR, ...extra], `${password}\n`, true);
  // A rerun finds the operator already there: change its password instead of failing.
  if ((await operator([])) !== 0 && (await operator(['--reset'])) !== 0) {
    deps.error(chalk.red(`The demo is running, but the console user "${OPERATOR}" could not be created.`));
    deps.error(`Read why with: docker compose -f "${file}" -p ${PROJECT} logs console`);
    return 1;
  }

  deps.log('');
  deps.log(chalk.green('The demo is ready.'));
  deps.log(`  Attack it   ${chalk.cyan(LAB_URL)}`);
  deps.log(`  Console     ${chalk.cyan(CONSOLE_URL)}   user ${chalk.bold(OPERATOR)}   password ${chalk.bold(password)}`);
  deps.log('');
  deps.log('Use localhost, not 127.0.0.1: DPoP proofs sign the URL.');
  deps.log('Stop it with: npx @dylantovar/zero-trust-guard-cli demo down   (add --wipe to erase the data)');
  if (options.open) await deps.openUrl(LAB_URL);
  return 0;
}
