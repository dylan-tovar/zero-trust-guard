import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

export const PG_POOL = Symbol('PG_POOL');

/** What a repository needs: run a query, on the pool or inside a transaction. */
export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>;
}

/** The only place that owns connections. Repositories receive a `Queryable`. */
@Injectable()
export class DatabaseService implements Queryable, OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  query<T extends QueryResultRow = QueryResultRow>(text: string, params: readonly unknown[] = []): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, [...params]);
  }

  /** Runs `work` in one transaction: commit if it resolves, roll back if it throws. */
  async transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const tx: Queryable = { query: (text, params = []) => client.query(text, [...params]) };
    try {
      await client.query('BEGIN');
      const result = await work(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      // A failing ROLLBACK (dead connection) must not hide the error that caused it.
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
