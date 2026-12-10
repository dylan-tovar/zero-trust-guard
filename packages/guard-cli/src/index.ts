#!/usr/bin/env node
import chalk from 'chalk';
import { Command, Option } from 'commander';
import { DEFAULT_DEMO_DIR, DEFAULT_REGISTRY, DEMO_TAG, defaultDemoDeps, runDemo } from './commands/demo.js';
import { defaultDeployDeps, runDeploy } from './commands/deploy.js';
import { defaultEventsDeps, parseSince, runEvents } from './commands/events.js';
import { runInit } from './commands/init.js';
import { defaultReadinessDeps, runReadiness } from './commands/readiness.js';
import { MODES, parseMode } from './options.js';
import { header } from './ui.js';
import { CLI_VERSION } from './version.js';

const program = new Command()
  .name('guard-cli')
  .description('Set up, try and check @dylantovar/zero-trust-guard in a NestJS project')
  .version(CLI_VERSION, '-v, --version', 'print the version')
  .configureHelp({
    styleTitle: (text) => chalk.bold(text),
    styleCommandText: (text) => chalk.cyan(text),
    styleSubcommandText: (text) => chalk.cyan(text),
    styleOptionText: (text) => chalk.green(text),
    styleArgumentText: (text) => chalk.yellow(text),
    styleDescriptionText: (text) => chalk.dim(text),
  })
  .addHelpText('beforeAll', () => `${header().slice(0, 2).join('\n')}\n`)
  .addHelpText(
    'after',
    `
${chalk.bold('Examples')}
  ${chalk.dim('$')} npx @dylantovar/zero-trust-guard-cli demo        ${chalk.dim('try it in about a minute, needs Docker')}
  ${chalk.dim('$')} npx @dylantovar/zero-trust-guard-cli init        ${chalk.dim('add the guard to this project')}
  ${chalk.dim('$')} npx @dylantovar/zero-trust-guard-cli readiness   ${chalk.dim('is it safe to move to the next mode?')}
  ${chalk.dim('$')} npx @dylantovar/zero-trust-guard-cli deploy      ${chalk.dim('engine and console for production')}
`,
  );

program
  .command('init')
  .description('Install the SDK, register the module and generate the env vars and a Redis compose file')
  .addOption(new Option('--mode <mode>', `adoption mode (${MODES.join(', ')})`).default('observe').argParser(parseMode))
  .option('--dry-run', 'show what would change without writing anything', false)
  .option('-y, --yes', 'accept every confirmation', false)
  .option('--skip-install', 'do not run the package manager', false)
  .option('--cwd <dir>', 'project directory', process.cwd())
  .addOption(new Option('--sdk-spec <spec>', 'SDK version, tarball or path (for testing)').hideHelp())
  .action(async (opts) => {
    process.exitCode = await runInit({
      mode: opts.mode,
      dryRun: opts.dryRun,
      yes: opts.yes,
      skipInstall: opts.skipInstall,
      cwd: opts.cwd,
      sdkSpec: opts.sdkSpec,
    });
  });

program
  .command('readiness')
  .description('Tell, from the traffic your guard has seen, whether it is safe to move to the next mode')
  .option('--redis-url <url>', "the guard's Redis (default: $REDIS_URL, else redis://localhost:6379)")
  .option('--prefix <prefix>', "the guard's redis.keyPrefix", '')
  .option('--hours <n>', 'how far back to look', (value) => Number(value), 24)
  .option('--json', 'print the report as JSON', false)
  .action(async (opts) => {
    const redisUrl: string = opts.redisUrl ?? process.env.REDIS_URL ?? 'redis://localhost:6379';
    process.exitCode = await runReadiness({ redisUrl, prefix: opts.prefix, hours: opts.hours, json: opts.json }, defaultReadinessDeps(redisUrl));
  });

program
  .command('events')
  .description('List recent requests the guard stored (needs `eventStream` on): which ones a stricter mode would reject, and why')
  .option('--redis-url <url>', "the guard's Redis (default: $REDIS_URL, else redis://localhost:6379)")
  .option('--prefix <prefix>', "the guard's redis.keyPrefix", '')
  .option('--since <duration>', 'how far back to look: 30m, 6h, 2d', '1h')
  .option('--would-reject', 'only requests the current mode let through that a stricter mode would reject', false)
  .option('--reason <reason>', 'only this reason (e.g. dpop_required)')
  .option('--route <text>', 'only routes containing this text (e.g. "POST /orders")')
  .option('--limit <n>', 'how many to show', (value) => Number(value), 50)
  .option('--json', 'print the events as JSON', false)
  .action(async (opts) => {
    const redisUrl: string = opts.redisUrl ?? process.env.REDIS_URL ?? 'redis://localhost:6379';
    process.exitCode = await runEvents(
      { redisUrl, prefix: opts.prefix, sinceMinutes: parseSince(opts.since), wouldReject: opts.wouldReject, reason: opts.reason, route: opts.route, limit: opts.limit, json: opts.json },
      defaultEventsDeps(redisUrl),
    );
  });

program
  .command('deploy')
  .description('Write a production Compose file and secrets for the risk engine and console (run again to upgrade)')
  .option('--redis-url <url>', "use your app's Redis instead of the bundled one")
  .option('--dry-run', 'show what would change without writing anything', false)
  .option('--cwd <dir>', 'where to write the files', process.cwd())
  .addOption(new Option('--registry <registry>', 'image registry (for testing)').default(DEFAULT_REGISTRY).hideHelp())
  .addOption(new Option('--tag <tag>', 'image tag (for testing)').default(DEMO_TAG).hideHelp())
  .action(async (opts) => {
    process.exitCode = await runDeploy(
      { cwd: opts.cwd, redisUrl: opts.redisUrl, dryRun: opts.dryRun, registry: opts.registry, tag: opts.tag },
      defaultDeployDeps(),
    );
  });

const demo = program
  .command('demo')
  .description('Start the full demo (API, risk engine, console) from prebuilt images, with one command')
  .option('--no-open', 'do not open the browser')
  .addOption(new Option('--dir <dir>', 'where the demo keeps its compose file').default(DEFAULT_DEMO_DIR).hideHelp())
  .addOption(new Option('--registry <registry>', 'image registry (for testing)').default(DEFAULT_REGISTRY).hideHelp())
  .addOption(new Option('--tag <tag>', 'image tag (for testing)').default(DEMO_TAG).hideHelp())
  .action(async (opts) => {
    process.exitCode = await runDemo({ action: 'up', wipe: false, open: opts.open, dir: opts.dir, registry: opts.registry, tag: opts.tag }, defaultDemoDeps());
  });

demo
  .command('down')
  .description('Stop the demo')
  .option('--wipe', 'also erase its data', false)
  .action(async (opts, command) => {
    const parent = command.parent!.opts();
    process.exitCode = await runDemo({ action: 'down', wipe: opts.wipe, open: false, dir: parent.dir, registry: parent.registry, tag: parent.tag }, defaultDemoDeps());
  });

await program.parseAsync();
