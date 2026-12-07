import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Migrator } from '../src/database/migrator.js';
import { createTestDatabase, type TestDatabase } from './support/test-database.js';

describe('Migrator against real Postgres', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase({ migrate: false });
  });
  afterAll(() => db.drop());

  it('creates the demo schema and tables, and a second run applies nothing', async () => {
    const migrator = new Migrator(db.pool, join(process.cwd(), 'migrations'));
    expect(await migrator.run()).toEqual(['001_init.sql']);
    expect(await migrator.run()).toEqual([]);
    const { rows } = await db.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'demo' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(
      ['accounts', 'orders', 'products', 'refresh_tokens', 'schema_migrations', 'transfers', 'users'],
    );
  });

  it('refuses a migration edited after it was applied', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ztg-migrations-'));
    await writeFile(join(dir, '001_a.sql'), 'CREATE TABLE demo.a (id int);');
    await new Migrator(db.pool, dir).run();
    await writeFile(join(dir, '001_a.sql'), 'CREATE TABLE demo.a (id bigint);');
    await expect(new Migrator(db.pool, dir).run()).rejects.toThrow(/edited after it was applied/);
  });

  it('rolls back a failing migration and records nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ztg-migrations-'));
    await writeFile(join(dir, '001_bad.sql'), 'CREATE TABLE demo.half (id int); SELECT boom();');
    await expect(new Migrator(db.pool, dir).run()).rejects.toThrow();
    const { rows } = await db.pool.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'half'`);
    expect(rows).toHaveLength(0);
  });
});
