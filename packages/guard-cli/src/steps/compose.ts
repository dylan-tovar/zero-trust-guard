import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Mode } from '../options.js';
import type { FileAction } from '../plan/actions.js';
import { renderTemplate } from '../render.js';

export const COMPOSE_FILE = 'docker-compose.zero-trust.yml';

/**
 * Plans the dedicated compose file. Redis only in v0.1; the risk engine and
 * PostgreSQL join in v0.2. The project's own compose file is never touched.
 */
export async function planCompose(input: { root: string; mode: Mode; existingRedis?: string }): Promise<FileAction> {
  const path = join(input.root, COMPOSE_FILE);
  const base = { id: 'compose', description: `Create ${COMPOSE_FILE} (Redis)`, path } as const;
  const existing = await access(path).then(() => readFile(path, 'utf8'), () => undefined);
  if (existing !== undefined) {
    return { ...base, status: 'skip', note: `${COMPOSE_FILE} already exists; it is never overwritten` };
  }
  if (input.existingRedis) {
    return { ...base, status: 'skip', note: `${input.existingRedis} already runs Redis` };
  }
  return { ...base, status: 'create', after: await renderTemplate('docker-compose.zero-trust.yml.ejs', { mode: input.mode }) };
}
