import chalk from 'chalk';
import { createTwoFilesPatch } from 'diff';
import { relative } from 'node:path';
import type { FileAction } from './plan/actions.js';
import type { InstallPlan } from './steps/install.js';

const MARK = { create: '+', update: '~', skip: '=', manual: '!' } as const;
const color = { create: chalk.green, update: chalk.yellow, skip: chalk.gray, manual: chalk.red } as const;

function colorizeDiff(patch: string): string[] {
  return patch
    .split('\n')
    .slice(4) // drop the "Index:", "====" and ---/+++ header lines
    .filter((line) => line !== '' && !line.startsWith('\\'))
    .map((line) => {
      if (line.startsWith('+')) return chalk.green(line);
      if (line.startsWith('-')) return chalk.red(line);
      return chalk.gray(line);
    });
}

/**
 * Human-readable plan. Secret actions never show their content; everything
 * else shows a diff. Returns lines so callers can print or test them.
 */
export function renderPreview(root: string, actions: readonly FileAction[], install?: InstallPlan, diffs = true): string[] {
  const lines: string[] = [`  ${chalk.bold('Planned changes')}`, ''];
  const pathOf = (action: FileAction) => relative(root, action.path) || action.path;
  const width = Math.max(7, ...actions.map((action) => pathOf(action).length));

  if (install?.status === 'run') {
    lines.push(`  ${chalk.green('+')} ${'install'.padEnd(6)}  ${'packages'.padEnd(width)}  ${chalk.gray(`${install.command} ${install.args!.join(' ')}`)}`);
  } else if (install) {
    lines.push(`  ${chalk.gray('=')} ${'install'.padEnd(6)}  ${'packages'.padEnd(width)}  ${chalk.gray(`skipped: ${install.note}`)}`);
  }

  for (const action of actions) {
    lines.push(`  ${color[action.status](MARK[action.status])} ${color[action.status](action.status.padEnd(6))}  ${pathOf(action).padEnd(width)}  ${chalk.gray(action.description)}`);
    if (action.status === 'skip' && action.note) lines.push(`      ${chalk.gray(action.note)}`);
  }

  for (const action of diffs ? actions : actions.filter((a) => a.status === 'manual')) {
    const path = pathOf(action);
    if (action.status === 'create' || action.status === 'update') {
      lines.push('', `  ${chalk.bold(path)}`);
      if (action.secret) {
        lines.push(chalk.gray('    (content hidden: it holds a secret)'));
      } else {
        lines.push(...colorizeDiff(createTwoFilesPatch(path, path, action.before ?? '', action.after ?? '', '', '', { context: 2 })).map((line) => `    ${line}`));
      }
    } else if (action.status === 'manual' && action.note) {
      lines.push('', `  ${chalk.red.bold(`Manual step: ${path}`)}`, `    ${action.note}`);
    }
  }
  return lines;
}
