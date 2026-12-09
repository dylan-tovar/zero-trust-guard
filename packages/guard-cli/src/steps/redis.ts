import { access, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

export interface ExistingRedis {
  /** The project configures Redis with `REDIS_HOST` and friends rather than a single URL. */
  readonly hostVariables: boolean;
  /** A compose file of the project that already runs Redis, relative to the project. */
  readonly composeFile?: string;
}

const COMPOSE_NAMES = ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];

const readIfExists = (path: string) => readFile(path, 'utf8').catch(() => undefined);
const exists = (path: string) => access(path).then(() => true, () => false);

/** Looks for a Redis the project already has. Reads `.env.example` and compose files, never `.env`. */
export async function detectRedis(root: string): Promise<ExistingRedis> {
  const example = (await readIfExists(join(root, '.env.example'))) ?? '';
  const declares = (name: string) => new RegExp(`^[ \\t]*${name}[ \\t]*=`, 'm').test(example);
  const hostVariables = declares('REDIS_HOST') && !declares('REDIS_URL');

  // The project folder and its parents up to the repository root: a monorepo keeps compose there.
  for (let dir = root; ; dir = dirname(dir)) {
    for (const name of COMPOSE_NAMES) {
      const content = await readIfExists(join(dir, name));
      if (content && /^\s*image:\s*["']?(?:[\w.-]+\/)*(?:redis|valkey)\b/m.test(content)) {
        return { hostVariables, composeFile: relative(root, join(dir, name)) };
      }
    }
    if ((await exists(join(dir, '.git'))) || dirname(dir) === dir) return { hostVariables };
  }
}
