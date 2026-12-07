#!/usr/bin/env node
import { Command, Option } from 'commander';
import { runInit } from './commands/init.js';
import { MODES, parseMode } from './options.js';

const program = new Command()
  .name('guard-cli')
  .description('Set up @dylantovar/zero-trust-guard in a NestJS project');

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

await program.parseAsync();
