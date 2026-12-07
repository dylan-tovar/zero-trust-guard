import { createHash } from 'node:crypto';
import { PasswordHasher } from '../src/core/security/password-hasher.js';
import { DatabaseService } from '../src/database/database.service.js';
import { buildSeedData } from '../src/seed/seed-data.js';
import { Seeder } from '../src/seed/seeder.js';
import { createTestDatabase, type TestDatabase } from './support/test-database.js';

const TABLES = ['users', 'accounts', 'products', 'orders'] as const;

/** One hash over every seeded table, ordered, so two runs can be compared byte for byte. */
async function fingerprint(db: TestDatabase): Promise<string> {
  const hash = createHash('sha256');
  for (const table of TABLES) {
    const { rows } = await db.pool.query(`SELECT * FROM demo.${table} ORDER BY id`);
    hash.update(JSON.stringify(rows));
  }
  return hash.digest('hex');
}

describe('seed against real Postgres (API-04)', () => {
  let db: TestDatabase;
  let seeder: Seeder;
  const hasher = new PasswordHasher();

  beforeAll(async () => {
    db = await createTestDatabase();
    seeder = new Seeder(new DatabaseService(db.pool));
  });
  afterAll(() => db.drop());

  it('two runs leave exactly the same data', async () => {
    await seeder.run(await buildSeedData(hasher));
    const first = await fingerprint(db);
    await seeder.run(await buildSeedData(hasher));
    expect(await fingerprint(db)).toBe(first);
  });

  it('loads 31 users, 31 accounts and 12 products', async () => {
    const count = async (table: string) => Number((await db.pool.query(`SELECT count(*) FROM demo.${table}`)).rows[0].count);
    expect(await count('users')).toBe(31);
    expect(await count('accounts')).toBe(31);
    expect(await count('products')).toBe(12);
    expect(await count('orders')).toBeGreaterThan(90);
  });

  it('resets runtime state back to the baseline', async () => {
    const { rows } = await db.pool.query<{ id: string }>('SELECT id FROM demo.users LIMIT 1');
    await db.pool.query(
      `INSERT INTO demo.refresh_tokens (id, family_id, user_id, token_hash, jkt, expires_at)
       VALUES (gen_random_uuid(), gen_random_uuid(), $1, 'h', 'k', now() + interval '1 day')`,
      [rows[0]!.id],
    );
    await seeder.run(await buildSeedData(hasher));
    expect((await db.pool.query('SELECT 1 FROM demo.refresh_tokens')).rowCount).toBe(0);
  });

  it('--if-empty leaves existing data alone and fills an empty database', async () => {
    await db.pool.query("UPDATE demo.users SET display_name = 'kept' WHERE email = 'user01@demo.test'");
    expect(await seeder.runIfEmpty(await buildSeedData(hasher))).toBe(false);
    expect((await db.pool.query("SELECT 1 FROM demo.users WHERE display_name = 'kept'")).rowCount).toBe(1);

    await db.pool.query('TRUNCATE demo.transfers, demo.refresh_tokens, demo.orders, demo.accounts, demo.products, demo.users');
    expect(await seeder.runIfEmpty(await buildSeedData(hasher))).toBe(true);
    expect((await db.pool.query('SELECT 1 FROM demo.users')).rowCount).toBe(31);
  });
});
