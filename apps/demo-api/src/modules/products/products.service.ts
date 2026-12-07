import { Injectable } from '@nestjs/common';
import { ProductRepository, type Product } from './product.repository.js';

@Injectable()
export class ProductsService {
  constructor(private readonly products: ProductRepository) {}

  /** The catalogue is public to every authenticated user: nothing is owned. */
  list(): Promise<Product[]> {
    return this.products.findAll();
  }
}
