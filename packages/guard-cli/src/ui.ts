import chalk from 'chalk';
import { stripVTControlCharacters } from 'node:util';

/** One look for every command. chalk already drops the colors under NO_COLOR and when output is not a terminal. */
export const sym = {
  ok: chalk.green('✔'),
  fail: chalk.red('✖'),
  warn: chalk.yellow('!'),
  info: chalk.cyan('›'),
} as const;

const visible = (text: string): number => stripVTControlCharacters(text).length;

/** The opening lines of every command. */
export function header(command?: string): string[] {
  return ['', `  ${chalk.cyan('◆')} ${chalk.bold('Zero-Trust Guard')}${command ? ` ${chalk.dim(`· ${command}`)}` : ''}`, ''];
}

/** A titled frame around lines that may carry colors; the width follows the longest of them. */
export function box(title: string, lines: readonly string[]): string[] {
  const inner = Math.max(visible(title) + 5, ...lines.map((line) => visible(line) + 4));
  const border = chalk.dim;
  const row = (line: string) => `  ${border('│')}  ${line}${' '.repeat(inner - 2 - visible(line))}${border('│')}`;
  return [
    `  ${border('┌─')} ${chalk.bold(title)} ${border(`${'─'.repeat(inner - visible(title) - 3)}┐`)}`,
    row(''),
    ...lines.map(row),
    row(''),
    `  ${border(`└${'─'.repeat(inner)}┘`)}`,
  ];
}

/** A share between 0 and 1 as a bar of `width` cells. */
export function bar(share: number, width = 10): string {
  const filled = Math.min(width, Math.max(share > 0 ? 1 : 0, Math.round(share * width)));
  return chalk.cyan('█'.repeat(filled)) + chalk.dim('░'.repeat(width - filled));
}

/** `label` padded to `width`, dimmed: the left column of a key-value list. */
export const key = (label: string, width: number): string => chalk.dim(label.padEnd(width));

/** The last lines of a failed command's output, dimmed and indented, ready to print under the error. */
export function failureTail(output: string, lines = 25): string[] {
  const kept = stripVTControlCharacters(output).split('\n').map((line) => line.trimEnd()).filter(Boolean).slice(-lines);
  return kept.map((line) => chalk.dim(`    ${line}`));
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

const seconds = (since: number): string => `${Math.max(1, Math.round((Date.now() - since) / 1000))}s`;

/**
 * Shows `label` with a spinner while `work` runs, then a ✔ or ✖ line. In a terminal it animates; elsewhere (CI,
 * pipes) it prints the start and the result as plain lines, so logs stay readable.
 */
export async function step<T>(label: string, work: () => Promise<T>, isOk: (result: T) => boolean = () => true, out: NodeJS.WriteStream = process.stdout): Promise<T> {
  const started = Date.now();
  const animate = Boolean(out.isTTY) && !process.env.CI;
  let timer: NodeJS.Timeout | undefined;
  let frame = 0;

  if (animate) {
    out.write('\x1b[?25l');
    const draw = () => {
      const elapsed = Date.now() - started > 3000 ? chalk.dim(` ${seconds(started)}`) : '';
      out.write(`\r\x1b[2K  ${chalk.cyan(FRAMES[frame++ % FRAMES.length])} ${label}${elapsed}`);
    };
    draw();
    timer = setInterval(draw, 80);
  } else {
    out.write(`  ${sym.info} ${label}\n`);
  }

  let ok = false;
  try {
    const result = await work();
    ok = isOk(result);
    return result;
  } finally {
    if (timer) clearInterval(timer);
    if (animate) out.write(`\r\x1b[2K  ${ok ? sym.ok : sym.fail} ${label} ${chalk.dim(seconds(started))}\n\x1b[?25h`);
    else out.write(`  ${ok ? sym.ok : sym.fail} ${label}\n`);
  }
}
