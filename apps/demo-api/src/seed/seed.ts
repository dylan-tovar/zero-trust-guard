// Command: resets the demo data to the fixed baseline. Run it after `pnpm build` and `pnpm migrate`.
// With `--if-empty` it only fills a database that has no users yet (what compose runs on every start).
import { Pool } from 'pg';
import { validateEnv } from '../core/config/env.validation.js';
import { PasswordHasher } from '../core/security/password-hasher.js';
import { DatabaseService } from '../database/database.service.js';
import { buildSeedData, LEGIT_USER_COUNT } from './seed-data.js';
import { Seeder } from './seeder.js';

const args = process.argv.slice(2);
// A mistyped flag must not fall through to the reset that truncates the tables.
if (args.some((arg) => arg !== '--if-empty')) throw new Error(`Unknown argument: ${args.join(' ')} (only --if-empty is accepted)`);
const env = validateEnv(process.env);
if (env.NODE_ENV === 'production') {
  throw new Error('Refusing to seed: the seed truncates every demo table and must never run in production');
}
const pool = new Pool({ connectionString: env.DATABASE_URL });
try {
  // Only purple-bench asks for more users than the demo's default.
  const data = await buildSeedData(new PasswordHasher(), Number(process.env.SEED_LEGIT_USERS ?? LEGIT_USER_COUNT));
  const seeder = new Seeder(new DatabaseService(pool));
  const applied = args.includes('--if-empty') ? await seeder.runIfEmpty(data) : await seeder.run(data).then(() => true);
  process.stdout.write(
    `${JSON.stringify(
      applied
        ? { message: 'seed applied', users: data.users.length, orders: data.orders.length, products: data.products.length }
        : { message: 'seed skipped: the database already has users' },
    )}\n`,
  );
} finally {
  await pool.end();
}
