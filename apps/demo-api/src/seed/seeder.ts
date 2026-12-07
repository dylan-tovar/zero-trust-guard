import type { DatabaseService, Queryable } from '../database/database.service.js';
import type { SeedData } from './seed-data.js';

/**
 * Replaces the demo data with `data` in one transaction. It truncates first,
 * so it also clears refresh tokens and transfers: a run always ends at the
 * same baseline.
 */
export class Seeder {
  constructor(private readonly db: Pick<DatabaseService, 'transaction'>) {}

  async run(data: SeedData): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query('TRUNCATE demo.transfers, demo.refresh_tokens, demo.orders, demo.accounts, demo.products, demo.users');
      await this.insertUsers(tx, data);
      await tx.query(
        `INSERT INTO demo.accounts (id, user_id, balance_cents)
         SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::bigint[])`,
        [data.accounts.map((a) => a.id), data.accounts.map((a) => a.userId), data.accounts.map((a) => a.balanceCents)],
      );
      await tx.query(
        `INSERT INTO demo.products (id, name, price_cents) SELECT * FROM unnest($1::int[], $2::text[], $3::int[])`,
        [data.products.map((p) => p.id), data.products.map((p) => p.name), data.products.map((p) => p.priceCents)],
      );
      await tx.query(
        `INSERT INTO demo.orders (id, user_id, total_cents, status, created_at)
         SELECT * FROM unnest($1::bigint[], $2::uuid[], $3::int[], $4::text[], $5::timestamptz[])`,
        [
          data.orders.map((o) => o.id),
          data.orders.map((o) => o.userId),
          data.orders.map((o) => o.totalCents),
          data.orders.map((o) => o.status),
          data.orders.map((o) => o.createdAt),
        ],
      );
    });
  }

  /** Seeds only a database without users, so a restart keeps what was done in the demo. Returns whether it did. */
  async runIfEmpty(data: SeedData): Promise<boolean> {
    const empty = await this.db.transaction(async (tx) => (await tx.query('SELECT 1 FROM demo.users LIMIT 1')).rows.length === 0);
    if (empty) await this.run(data);
    return empty;
  }

  private insertUsers(tx: Queryable, data: SeedData) {
    return tx.query(
      `INSERT INTO demo.users (id, email, display_name, password_hash, is_attacker, created_at)
       SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::boolean[], $6::timestamptz[])`,
      [
        data.users.map((u) => u.id),
        data.users.map((u) => u.email),
        data.users.map((u) => u.displayName),
        data.users.map((u) => u.passwordHash),
        data.users.map((u) => u.isAttacker),
        data.users.map((u) => u.createdAt),
      ],
    );
  }
}
