import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool } from 'pg';

/** Arbitrary constant: two processes migrating at once queue on it instead of racing. */
const ADVISORY_LOCK = 72_840_003;

/**
 * Applies `NNN_name.sql` files in order, each in its own transaction, and records a checksum. A file edited
 * after it was applied is refused: history is append-only, fix forward with a new migration. The console keeps
 * everything in its own schema, `console`, and never touches the engine's.
 */
export class Migrator {
  private readonly pool: Pool;
  private readonly directory: string;

  constructor(pool: Pool, directory: string) {
    this.pool = pool;
    this.directory = directory;
  }

  /** Returns the names of the migrations applied by this run. */
  async run(): Promise<string[]> {
    const files = (await readdir(this.directory)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const client = await this.pool.connect();
    const applied: string[] = [];
    try {
      await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK]);
      await client.query('CREATE SCHEMA IF NOT EXISTS console');
      await client.query(`CREATE TABLE IF NOT EXISTS console.schema_migrations (
        name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
      const done = new Map(
        (await client.query<{ name: string; checksum: string }>('SELECT name, checksum FROM console.schema_migrations')).rows.map(
          (r) => [r.name, r.checksum] as const,
        ),
      );
      for (const file of files) {
        const sql = await readFile(join(this.directory, file), 'utf8');
        const checksum = createHash('sha256').update(sql).digest('hex');
        const previous = done.get(file);
        if (previous !== undefined) {
          if (previous !== checksum) throw new Error(`Migration ${file} was edited after it was applied`);
          continue;
        }
        try {
          await client.query('BEGIN');
          await client.query(sql);
          await client.query('INSERT INTO console.schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
        applied.push(file);
      }
      return applied;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK]).catch(() => undefined);
      client.release();
    }
  }
}
