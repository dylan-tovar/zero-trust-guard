import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { FileAction } from '../plan/actions.js';

export class ApplyError extends Error {}

const read = (path: string) => readFile(path, 'utf8').catch(() => undefined);

/**
 * Writes the create/update actions. First checks every file is still exactly
 * as it was when planned (a `create` target must not exist, an `update`
 * target must be unchanged), so a change made while the user was deciding is
 * never overwritten, and nothing is written if any check fails.
 */
export async function applyFileActions(actions: readonly FileAction[]): Promise<string[]> {
  const todo = actions.filter((a) => a.status === 'create' || a.status === 'update');

  for (const action of todo) {
    const current = await read(action.path);
    const expected = action.status === 'create' ? undefined : action.before;
    if (current !== expected) {
      throw new ApplyError(`${action.path} changed since it was planned. Nothing was written; run the command again.`);
    }
  }

  const written: string[] = [];
  for (const action of todo) {
    await mkdir(dirname(action.path), { recursive: true });
    await writeFile(action.path, action.after!);
    if (action.secret) await chmod(action.path, 0o600);
    written.push(action.path);
  }
  return written;
}
