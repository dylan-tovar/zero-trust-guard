import chalk from 'chalk';
import { spawn } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { DetectionError, detectProject } from '../detect/project.js';
import type { InitOptions } from '../options.js';
import type { FileAction } from '../plan/actions.js';
import { renderPreview } from '../preview.js';
import { planAppModule } from '../steps/app-module.js';
import { ApplyError, applyFileActions } from '../steps/apply.js';
import { planCompose } from '../steps/compose.js';
import { planEnv } from '../steps/env.js';
import { planInstall } from '../steps/install.js';
import { detectRedis, type ExistingRedis } from '../steps/redis.js';

/** Everything with side effects, injectable so the whole command can be tested. */
export interface InitDeps {
  readonly isTTY: boolean;
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
  readonly confirm: (message: string) => Promise<boolean>;
  /** Runs a command in `cwd` and resolves with its exit code. */
  readonly exec: (command: string, args: readonly string[], cwd: string) => Promise<number>;
  readonly randomKey?: () => string;
}

export function defaultDeps(): InitDeps {
  return {
    isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    confirm: async (message) => (await import('@inquirer/prompts')).confirm({ message, default: true }),
    exec: (command, args, cwd) =>
      new Promise((resolveExit) => {
        const child = spawn(command, [...args], { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
        child.on('error', () => resolveExit(127));
        child.on('exit', (code) => resolveExit(code ?? 1));
      }),
  };
}

function nextSteps(options: InitOptions, redis: ExistingRedis): string[] {
  const steps = [
    redis.composeFile
      ? `Start your own Redis (${redis.composeFile}).`
      : 'Start Redis:  docker compose -f docker-compose.zero-trust.yml up -d',
    'Copy the variables from .env.example into your .env (ENGINE_KEY is already there if it was generated).',
  ];
  if (options.mode === 'full') {
    steps.push('Fill ACCESS_TOKEN_ISSUER, ACCESS_TOKEN_AUDIENCE, ACCESS_TOKEN_JWKS_URL and PUBLIC_ORIGIN: full mode will not start without them.');
    steps.push('Clients must send DPoP-bound tokens; see the SDK README for the optional token issuer and client.');
  } else {
    steps.push(`Start your app. The SDK runs in ${options.mode} mode.`);
    steps.push(
      options.mode === 'observe'
        ? 'Nothing is rejected yet: the events mark what would be. Move to rate-limit or full when they look right.'
        : 'Blocks and rate limits are enforced; tokens and DPoP are not required yet.',
    );
  }
  if (options.mode !== 'full') {
    steps.push('To score sessions with the risk engine, set `sessionId: (req) => ...` in ZeroTrustModule: without it no session is scored.');
  }
  return steps.map((s, i) => `  ${i + 1}. ${s}`);
}

/** Returns the process exit code. Never throws for expected failures. */
export async function runInit(options: InitOptions, deps: InitDeps = defaultDeps()): Promise<number> {
  const root = resolve(options.cwd);
  const say = deps.log;

  let project;
  try {
    project = await detectProject(root);
  } catch (error) {
    if (!(error instanceof DetectionError)) throw error;
    deps.error(chalk.red(`✖ ${error.message}`));
    deps.error('No changes were made.');
    return 1;
  }
  for (const warning of project.warnings) say(chalk.yellow(`! ${warning}`));

  // 1. Plan everything in memory. Nothing is written until the user agrees.
  const install = planInstall(project, options);
  const redis = await detectRedis(root);
  const { hostVariables } = redis;
  const actions: FileAction[] = [
    await planAppModule({ root, mode: options.mode, hostVariables }),
    ...(await planEnv({ root, mode: options.mode, randomKey: deps.randomKey, hostVariables })),
    await planCompose({ root, mode: options.mode, existingRedis: redis.composeFile }),
  ];
  say('');
  for (const line of renderPreview(root, actions, install)) say(line);
  say('');

  const pending = actions.filter((a) => a.status === 'create' || a.status === 'update');
  if (install.status === 'skip' && pending.length === 0) {
    say(chalk.green('Nothing to do: the project is already set up.'));
    return 0;
  }
  if (options.dryRun) {
    say(chalk.cyan('Dry run: nothing was written and nothing was installed.'));
    return 0;
  }

  // 2. Confirm.
  if (!options.yes) {
    if (!deps.isTTY) {
      deps.error(chalk.red('✖ Not running in a terminal, so there is nobody to confirm. Re-run with --yes to apply, or --dry-run to preview.'));
      deps.error('No changes were made.');
      return 1;
    }
    if (!(await deps.confirm('Apply these changes?'))) {
      say('No changes were made.');
      return 0;
    }
  }
  const approved: FileAction[] = [];
  for (const action of pending) {
    if (action.confirm && !options.yes && !(await deps.confirm(action.confirm))) {
      say(chalk.yellow(`Skipped ${relative(root, action.path)} (not confirmed).`));
      continue;
    }
    approved.push(action);
  }

  // 3. Install first: if it fails, this tool has written nothing.
  if (install.status === 'run') {
    say(chalk.cyan(`Running: ${install.command} ${install.args!.join(' ')}`));
    const code = await deps.exec(install.command!, install.args!, root);
    if (code !== 0) {
      deps.error(chalk.red(`✖ Package install failed (exit ${code}).`));
      deps.error('This tool wrote nothing, but your package manager may have changed package.json, the lock file or its settings. Check `git status`, fix the error and run init again.');
      return 1;
    }
  }

  // 4. Write the files.
  try {
    const written = await applyFileActions(approved);
    for (const path of written) say(chalk.green(`✔ ${relative(root, path)}`));
  } catch (error) {
    if (!(error instanceof ApplyError)) throw error;
    deps.error(chalk.red(`✖ ${error.message}`));
    return 1;
  }

  say('');
  say(chalk.bold('Next steps:'));
  for (const line of nextSteps(options, redis)) say(line);
  return 0;
}
