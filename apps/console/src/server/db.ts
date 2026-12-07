import { Pool } from 'pg';
import { env } from './env.ts';

const globalForPool = globalThis as unknown as { consolePool?: Pool };

/** One pool per process. Kept on `globalThis` so development reloads do not open a new one each time. */
export function pool(): Pool {
  globalForPool.consolePool ??= new Pool({ connectionString: env().DATABASE_URL, max: 10 });
  return globalForPool.consolePool;
}
