import { Injectable } from '@nestjs/common';
import type { Queryable } from '../../database/database.service.js';

export interface Account {
  readonly id: string;
  readonly userId: string;
  readonly balanceCents: number;
}

@Injectable()
export class AccountRepository {
  /**
   * Locks the given accounts until the transaction ends. Always in id order:
   * two transfers going in opposite directions then queue instead of deadlocking.
   */
  async lockForTransfer(ids: readonly string[], tx: Queryable): Promise<Account[]> {
    const { rows } = await tx.query<{ id: string; user_id: string; balance_cents: string }>(
      'SELECT id, user_id, balance_cents FROM demo.accounts WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [ids],
    );
    return rows.map((r) => ({ id: r.id, userId: r.user_id, balanceCents: Number(r.balance_cents) }));
  }

  async adjustBalance(id: string, deltaCents: number, tx: Queryable): Promise<void> {
    await tx.query('UPDATE demo.accounts SET balance_cents = balance_cents + $2 WHERE id = $1', [id, deltaCents]);
  }
}
