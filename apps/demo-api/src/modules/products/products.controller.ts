import { Controller, Get, UseGuards } from '@nestjs/common';
import { MinTrustScore } from '@dylantovar/zero-trust-guard';
import { AccessTokenGuard } from '../auth/access-token.guard.js';
import type { Product } from './product.repository.js';
import { ProductsService } from './products.service.js';

// Low criticality: any session with a score of 30 or more.
@Controller('products')
@UseGuards(AccessTokenGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @MinTrustScore(30)
  list(): Promise<Product[]> {
    return this.products.list();
  }
}
