import { randomBytes } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import ignore from 'ignore';
import type { Mode } from '../options.js';
import type { FileAction } from '../plan/actions.js';

const HEADER = '# Zero-Trust Guard';

interface Variable {
  readonly name: string;
  /** Default written to `.env.example`. Secrets are never given a value. */
  readonly example: string;
}

/** Variables the generated module reads, per mode. */
export function envVariables(mode: Mode): readonly Variable[] {
  const base: Variable[] = [
    { name: 'REDIS_URL', example: 'redis://localhost:6379' },
    { name: 'ENGINE_URL', example: 'http://localhost:4000' },
    { name: 'ENGINE_KEY', example: '' },
    { name: 'PUBLIC_ORIGIN', example: '' },
  ];
  if (mode !== 'full') return base;
  return [
    ...base,
    { name: 'ACCESS_TOKEN_ISSUER', example: '' },
    { name: 'ACCESS_TOKEN_AUDIENCE', example: '' },
    { name: 'ACCESS_TOKEN_JWKS_URL', example: '' },
  ];
}

const exists = (path: string) => access(path).then(() => true, () => false);
const readIfExists = async (path: string) => ((await exists(path)) ? readFile(path, 'utf8') : undefined);
const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasVariable = (text: string, name: string) => new RegExp(`^[ \\t]*${escapeRegExp(name)}[ \\t]*=`, 'm').test(text);

/** Appends `lines` to `text`, keeping its line endings and making sure it ends cleanly. */
function appendLines(text: string, lines: readonly string[]): string {
  const eol = eolOf(text);
  const needsBreak = text.length > 0 && !text.endsWith('\n');
  const separator = text.length > 0 ? (needsBreak ? eol + eol : eol) : '';
  return `${text}${separator}${lines.join(eol)}${eol}`;
}

function planExample(root: string, text: string | undefined, mode: Mode, hostVariables: boolean): FileAction {
  const path = join(root, '.env.example');
  const current = text ?? '';
  const missing = envVariables(mode).filter((v) => !(hostVariables && v.name === 'REDIS_URL') && !hasVariable(current, v.name));
  if (missing.length === 0) {
    return { id: 'env-example', description: 'Add variables to .env.example', path, status: 'skip', note: 'already has every variable' };
  }
  const lines = missing.map((v) => `${v.name}=${v.example}`);
  if (!current.includes(HEADER)) lines.unshift(HEADER);
  return {
    id: 'env-example',
    description: `Add ${missing.map((v) => v.name).join(', ')} to .env.example`,
    path,
    status: text === undefined ? 'create' : 'update',
    before: text,
    after: appendLines(current, lines),
  };
}

/** True when git would ignore `file` (relative to `root`), reading the project and repository `.gitignore`. */
export async function isGitIgnored(root: string, file: string): Promise<boolean> {
  const sources: Array<{ dir: string }> = [{ dir: root }];
  for (let dir = root; ; dir = dirname(dir)) {
    if (await exists(join(dir, '.git'))) {
      if (dir !== root) sources.push({ dir });
      break;
    }
    if (dirname(dir) === dir) break;
  }
  for (const { dir } of sources) {
    const content = await readIfExists(join(dir, '.gitignore'));
    if (content !== undefined && ignore().add(content).ignores(relative(dir, join(root, file)))) return true;
  }
  return false;
}

function engineKeyValue(text: string): string | undefined {
  const match = /^[ \t]*ENGINE_KEY[ \t]*=(.*)$/m.exec(text);
  return match ? match[1]!.trim().replace(/^["']|["']$/g, '') : undefined;
}

async function planEngineKey(root: string, text: string | undefined, randomKey: () => string): Promise<FileAction> {
  const path = join(root, '.env');
  const base = { id: 'env-engine-key', description: 'Generate ENGINE_KEY in .env', path, secret: true } as const;

  if (text !== undefined && engineKeyValue(text)) {
    return { ...base, status: 'skip', note: 'ENGINE_KEY already has a value; it is never overwritten' };
  }
  if (!(await isGitIgnored(root, '.env'))) {
    return {
      ...base,
      status: 'manual',
      note: '.env is not listed in .gitignore, so no secret was written. Add ".env" to .gitignore and run init again, or set ENGINE_KEY yourself.',
    };
  }
  const line = `ENGINE_KEY=${randomKey()}`;
  const confirm = 'Generate a random ENGINE_KEY and write it to .env?';
  if (text === undefined) return { ...base, status: 'create', after: appendLines('', [line]), confirm };
  if (engineKeyValue(text) === '') {
    return { ...base, status: 'update', before: text, after: text.replace(/^([ \t]*)ENGINE_KEY[ \t]*=.*$/m, () => line), confirm };
  }
  return { ...base, status: 'update', before: text, after: appendLines(text, [line]), confirm };
}

/** Plans the `.env.example` and `.env` changes. Writes nothing. */
export async function planEnv(input: {
  root: string;
  mode: Mode;
  randomKey?: () => string;
  /** The project already configures Redis with `REDIS_HOST`, so no `REDIS_URL` is added. */
  hostVariables?: boolean;
}): Promise<FileAction[]> {
  const random = input.randomKey ?? (() => randomBytes(32).toString('hex'));
  const example = await readIfExists(join(input.root, '.env.example'));
  const env = await readIfExists(join(input.root, '.env'));
  return [planExample(input.root, example, input.mode, input.hostVariables ?? false), await planEngineKey(input.root, env, random)];
}
