import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { MinTrustScore } from '@dylantovar/zero-trust-guard';
import { AccessTokenGuard } from '../auth/access-token.guard.js';
import { CurrentUser, type AuthContext } from '../auth/auth-context.js';
import type { Order } from './order.repository.js';
import { OrdersService } from './orders.service.js';

// Medium criticality: score 50 or more, and only the owner's orders.
@Controller('orders')
@UseGuards(AccessTokenGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get(':id')
  @MinTrustScore(50)
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthContext): Promise<Order> {
    return this.orders.getOwned(id, user.userId);
  }
}
