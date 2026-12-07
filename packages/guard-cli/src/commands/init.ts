import chalk from 'chalk';
import { resolve } from 'node:path';
import { DetectionError, detectProject } from '../detect/project.js';
import type { InitOptions } from '../options.js';

/** Returns the process exit code. Never throws for expected failures. */
export async function runInit(options: InitOptions): Promise<number> {
  const cwd = resolve(options.cwd);
  try {
    const project = await detectProject(cwd);
    for (const warning of project.warnings) console.log(chalk.yellow(`! ${warning}`));
    console.log(
      `Detected NestJS${project.nestMajor ? ` ${project.nestMajor}` : ''} on Express, using ${project.packageManager}.`,
    );
    return 0;
  } catch (error) {
    if (error instanceof DetectionError) {
      console.error(chalk.red(`✖ ${error.message}`));
      console.error('No changes were made.');
      return 1;
    }
    throw error;
  }
}
