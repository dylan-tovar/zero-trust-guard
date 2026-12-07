import { HttpStatus, Injectable } from '@nestjs/common';
import { BusinessException } from '../../core/exceptions/business.exception.js';
import { OrderRepository, type Order } from './order.repository.js';

@Injectable()
export class OrdersService {
  constructor(private readonly orders: OrderRepository) {}

  /** A missing order and somebody else's order both answer 404: the API never confirms that an id exists. */
  async getOwned(id: number, userId: string): Promise<Order> {
    // Out-of-range ids would make Postgres fail with a 500 instead of a plain "not found".
    const order = Number.isSafeInteger(id) && id > 0 ? await this.orders.findOwnedBy(id, userId) : undefined;
    if (!order) throw new BusinessException(HttpStatus.NOT_FOUND, 'not_found', 'order_not_found');
    return order;
  }
}
