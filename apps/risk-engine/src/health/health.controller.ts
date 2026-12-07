import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { DatabaseService } from '../database/database.service.js';
import { REDIS } from '../redis/redis.module.js';

export interface HealthStatus {
  readonly status: 'ok';
}

/** Answers 200 only when both stores respond, so "healthy" means "can do its job". Carries no data. */
@Controller('health')
export class HealthController {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly db: DatabaseService,
  ) {}

  @Get()
  async check(): Promise<HealthStatus> {
    try {
      await Promise.all([this.redis.ping(), this.db.query('SELECT 1')]);
    } catch {
      throw new ServiceUnavailableException({ status: 'unavailable' });
    }
    return { status: 'ok' };
  }
}
