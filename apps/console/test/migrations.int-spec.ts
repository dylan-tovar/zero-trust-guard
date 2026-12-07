import { cp, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Migrator } from '../src/server/migrator.ts';
import { createTestDatabase, type TestDatabase } from './support/test-database.ts';

describe('console migrations (integration)', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase({ migrate: false });
  });
  afterAll(() => db.drop());

  it('creates the console schema with its three tables, and applies nothing twice', async () => {
    const migrator = new Migrator(db.pool, join(process.cwd(), 'migrations'));
    expect(await migrator.run()).toEqual(['001_init.sql']);
    expect(await migrator.run()).toEqual([]);
    const { rows } = await db.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'console' ORDER BY table_name");
    expect(rows.map((r) => r.table_name)).toEqual(['login_attempts', 'operators', 'schema_migrations', 'sessions']);
  });

  it('never touches the engine schema', async () => {
    const { rows } = await db.pool.query("SELECT 1 FROM information_schema.schemata WHERE schema_name = 'engine'");
    expect(rows).toEqual([]);
  });

  it('only accepts usernames in the allowed form', async () => {
    const insert = (username: string) => db.pool.query("INSERT INTO console.operators (username, password_hash) VALUES ($1, 'x')", [username]);
    await expect(insert('ana.perez')).resolves.toBeDefined();
    for (const bad of ['ab', 'Ana', 'has space', 'a'.repeat(33), "a';--"]) await expect(insert(bad)).rejects.toThrow();
  });

  it('refuses a migration that was edited after it was applied', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'console-migrations-'));
    await cp(join(process.cwd(), 'migrations'), dir, { recursive: true });
    await writeFile(join(dir, '001_init.sql'), '-- edited\n');
    await expect(new Migrator(db.pool, dir).run()).rejects.toThrow(/edited after it was applied/);
  });
});
