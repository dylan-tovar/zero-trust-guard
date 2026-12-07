// Command: applies pending migrations and exits. Run it after `pnpm build`.
import { join } from 'node:path';
import { Pool } from 'pg';
import { validateEnv } from '../core/config/env.validation.js';
import { Migrator } from './migrator.js';

const env = validateEnv(process.env);
const pool = new Pool({ connectionString: env.DATABASE_URL });
try {
  const applied = await new Migrator(pool, env.MIGRATIONS_DIR ?? join(process.cwd(), 'migrations')).run();
  process.stdout.write(`${JSON.stringify({ message: 'migrations applied', applied })}\n`);
} finally {
  await pool.end();
}
