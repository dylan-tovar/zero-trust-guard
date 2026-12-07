// Command: resets the demo data to the fixed baseline. Run it after `pnpm build` and `pnpm migrate`.
import { Pool } from 'pg';
import { validateEnv } from '../core/config/env.validation.js';
import { PasswordHasher } from '../core/security/password-hasher.js';
import { DatabaseService } from '../database/database.service.js';
import { buildSeedData } from './seed-data.js';
import { Seeder } from './seeder.js';

const env = validateEnv(process.env);
if (env.NODE_ENV === 'production') {
  throw new Error('Refusing to seed: the seed truncates every demo table and must never run in production');
}
const pool = new Pool({ connectionString: env.DATABASE_URL });
try {
  const data = await buildSeedData(new PasswordHasher());
  await new Seeder(new DatabaseService(pool)).run(data);
  process.stdout.write(
    `${JSON.stringify({ message: 'seed applied', users: data.users.length, orders: data.orders.length, products: data.products.length })}\n`,
  );
} finally {
  await pool.end();
}
