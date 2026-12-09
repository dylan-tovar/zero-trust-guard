import chalk from 'chalk';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { renderTemplate } from '../render.js';
import { CLI_VERSION } from '../version.js';
import { box, failureTail, header, key, step, sym } from '../ui.js';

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
  /** Shows progress while `work` runs. Without it the work just runs. */
  readonly step?: <T>(label: string, work: () => Promise<T>, isOk?: (result: T) => boolean) => Promise<T>;
  /** The output of the last command that failed, once. Printed under the error, after the spinner is gone. */
  readonly failureOutput?: () => string;
}

export function defaultDemoDeps(): DemoDeps {
  let failure = '';
  const run = (command: string, args: readonly string[], input?: string, quiet = false) =>
    new Promise<number>((resolve) => {
      const child = spawn(command, [...args], {
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      });
      // The output is kept, not streamed: the spinner owns the terminal. It is shown only if the command fails.
      const output: Buffer[] = [];
      child.stdout?.on('data', (chunk: Buffer) => output.push(chunk));
      child.stderr?.on('data', (chunk: Buffer) => output.push(chunk));
      child.on('error', () => resolve(127));
      child.on('close', (code) => {
        if (code !== 0 && !quiet) failure = Buffer.concat(output).toString('utf8');
        resolve(code ?? 1);
      });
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
    step,
    failureOutput: () => {
      const text = failure;
      failure = '';
      return text;
    },
  };
}

const run = <T>(deps: DemoDeps, label: string, work: () => Promise<T>, isOk?: (result: T) => boolean): Promise<T> =>
  deps.step ? deps.step(label, work, isOk) : work();
const exitedOk = (code: number): boolean => code === 0;

const composeArgs = (file: string) => ['compose', '-f', file, '-p', PROJECT];
const exists = (path: string) => stat(path).then(() => true, () => false);

export async function runDemo(options: DemoOptions, deps: DemoDeps): Promise<number> {
  const file = join(options.dir, 'docker-compose.yml');
  return options.action === 'down' ? stop(options, file, deps) : start(options, file, deps);
}

async function stop(options: DemoOptions, file: string, deps: DemoDeps): Promise<number> {
  if (!(await exists(file))) {
    deps.log(`  ${sym.info} Nothing to stop: the demo has not been started on this machine.`);
    return 0;
  }
  for (const line of header('demo down')) deps.log(line);
  const code = await run(deps, options.wipe ? 'Stopping the demo and erasing its data' : 'Stopping the demo', () => deps.exec('docker', [...composeArgs(file), 'down', ...(options.wipe ? ['-v'] : [])]), exitedOk);
  if (code !== 0) {
    deps.error(`  ${sym.fail} Docker could not stop the demo.`);
    for (const line of failureTail(deps.failureOutput?.() ?? '')) deps.error(line);
    return 1;
  }
  deps.log('');
  deps.log(options.wipe ? `  ${sym.ok} Demo stopped and its data erased.` : `  ${sym.ok} Demo stopped. Its data is kept; run ${chalk.cyan('demo down --wipe')} to erase it.`);
  deps.log('');
  return 0;
}

async function start(options: DemoOptions, file: string, deps: DemoDeps): Promise<number> {
  if ((await deps.exec('docker', ['compose', 'version'], undefined, true)) !== 0) {
    deps.error(`${sym.fail} Docker Compose is required (Docker Desktop, or Docker Engine with the Compose plugin).`);
    deps.error('  Install it from https://docs.docker.com/get-docker/ and run this command again.');
    return 1;
  }
  if ((await deps.exec('docker', ['info'], undefined, true)) !== 0) {
    deps.error(`${sym.fail} Docker is installed but not running. Start Docker Desktop (or the Docker service) and try again.`);
    return 1;
  }

  await mkdir(options.dir, { recursive: true });
  await writeFile(file, await renderTemplate('demo-compose.yml.ejs', { registry: options.registry, tag: options.tag }));
  await writeFile(join(options.dir, 'init.sql'), await renderTemplate('demo-init.sql'));

  for (const line of header('demo')) deps.log(line);
  deps.log(chalk.dim(`  Images ${options.registry}, version ${options.tag}. The first run downloads them.`));
  deps.log('');
  if ((await run(deps, 'Starting the demo', () => deps.exec('docker', [...composeArgs(file), 'up', '-d', '--wait']), exitedOk)) !== 0) {
    deps.error(`  ${sym.fail} The demo did not start or did not become healthy.`);
    for (const line of failureTail(deps.failureOutput?.() ?? '')) deps.error(line);
    deps.error(`  Read why with: docker compose -f "${file}" -p ${PROJECT} logs`);
    return 1;
  }

  const password = deps.randomPassword();
  const operator = (extra: string[]) =>
    deps.exec('docker', [...composeArgs(file), 'exec', '-T', 'console', 'node', 'scripts/create-operator.ts', OPERATOR, ...extra], `${password}\n`, true);
  // A rerun finds the operator already there: change its password instead of failing.
  const created = await run(deps, 'Creating the console user', async () => (await operator([])) === 0 || (await operator(['--reset'])) === 0, Boolean);
  if (!created) {
    deps.error(`  ${sym.fail} The demo is running, but the console user "${OPERATOR}" could not be created.`);
    deps.error(`  Read why with: docker compose -f "${file}" -p ${PROJECT} logs console`);
    return 1;
  }

  deps.log('');
  for (const line of box('The demo is ready', [
    `${key('Attack lab', 12)}${chalk.cyan(LAB_URL)}`,
    `${key('Console', 12)}${chalk.cyan(CONSOLE_URL)}`,
    `${key('Username', 12)}${chalk.bold(OPERATOR)}`,
    `${key('Password', 12)}${chalk.bold(password)}`,
  ])) {
    deps.log(line);
  }
  deps.log('');
  deps.log(`  ${sym.info} Use ${chalk.bold('localhost')}, not 127.0.0.1: DPoP proofs sign the URL.`);
  deps.log(`  ${sym.info} Stop it with ${chalk.cyan('npx @dylantovar/zero-trust-guard-cli demo down')} ${chalk.dim('(add --wipe to erase the data)')}`);
  deps.log('');
  if (options.open) await deps.openUrl(LAB_URL);
  return 0;
}
