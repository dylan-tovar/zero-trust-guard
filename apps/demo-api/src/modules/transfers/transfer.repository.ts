import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Queryable } from '../../database/database.service.js';

export interface Transfer {
  readonly id: string;
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly amountCents: number;
  readonly createdAt: Date;
}

@Injectable()
export class TransferRepository {
  async create(
    input: { userId: string; fromAccountId: string; toAccountId: string; amountCents: number },
    tx: Queryable,
  ): Promise<Transfer> {
    const id = randomUUID();
    const { rows } = await tx.query<{ created_at: Date }>(
      `INSERT INTO demo.transfers (id, user_id, from_account_id, to_account_id, amount_cents)
       VALUES ($1, $2, $3, $4, $5) RETURNING created_at`,
      [id, input.userId, input.fromAccountId, input.toAccountId, input.amountCents],
    );
    return {
      id,
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amountCents: input.amountCents,
      createdAt: rows[0]!.created_at,
    };
  }
}
