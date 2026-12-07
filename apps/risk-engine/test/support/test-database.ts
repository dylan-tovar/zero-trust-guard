import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Pool } from 'pg';
import { Migrator } from '../../src/database/migrator.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgresql://ztg:ztg-dev-only@localhost:5432/ztg';

export interface TestDatabase {
  readonly url: string;
  readonly pool: Pool;
  drop(): Promise<void>;
}

/**
 * A throwaway database with every migration applied, so tests never touch the
 * development data and can run in parallel. Needs the compose Postgres.
 */
export async function createTestDatabase(options: { migrate?: boolean } = {}): Promise<TestDatabase> {
  const name = `ztg_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: ADMIN_URL });
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString() });
  // Dropping with FORCE kills any connection still open; that is expected at teardown, not a failure.
  pool.on('error', () => undefined);
  if (options.migrate !== false) await new Migrator(pool, join(process.cwd(), 'migrations')).run();
  return {
    url: url.toString(),
    pool,
    async drop() {
      await pool.end();
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
