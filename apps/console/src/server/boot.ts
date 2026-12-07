import { join } from 'node:path';
import { pool } from './db.ts';
import { env } from './env.ts';
import { Migrator } from './migrator.ts';

/** Runs once when the server starts: refuses a bad environment, then brings the `console` schema up to date. */
export async function boot(): Promise<void> {
  const settings = env();
  const applied = await new Migrator(pool(), settings.MIGRATIONS_DIR ?? join(process.cwd(), 'migrations')).run();
  process.stdout.write(`${JSON.stringify({ level: 'info', message: 'console ready', migrationsApplied: applied })}\n`);
}
