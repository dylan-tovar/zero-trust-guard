import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';

export interface Order {
  readonly id: number;
  readonly totalCents: number;
  readonly status: string;
  readonly createdAt: Date;
}

@Injectable()
export class OrderRepository {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The owner is part of the query, so another user's row is never even read:
   * "not yours" and "does not exist" cannot be told apart, here or later.
   */
  async findOwnedBy(id: number, userId: string): Promise<Order | undefined> {
    const { rows } = await this.db.query<{ id: string; total_cents: number; status: string; created_at: Date }>(
      'SELECT id, total_cents, status, created_at FROM demo.orders WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    const row = rows[0];
    return row && { id: Number(row.id), totalCents: row.total_cents, status: row.status, createdAt: row.created_at };
  }
}
