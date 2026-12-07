import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';

export interface Product {
  readonly id: number;
  readonly name: string;
  readonly priceCents: number;
}

@Injectable()
export class ProductRepository {
  constructor(private readonly db: DatabaseService) {}

  async findAll(): Promise<Product[]> {
    const { rows } = await this.db.query<{ id: number; name: string; price_cents: number }>(
      'SELECT id, name, price_cents FROM demo.products ORDER BY id',
    );
    return rows.map((r) => ({ id: r.id, name: r.name, priceCents: r.price_cents }));
  }
}
