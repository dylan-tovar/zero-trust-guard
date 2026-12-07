import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { Keys } from '../redis/keys.js';
import { KEYS, REDIS } from '../redis/redis.module.js';

export const COUNTERS = ['received', 'invalid', 'duplicates', 'dropped', 'processed', 'failed'] as const;
export type Counter = (typeof COUNTERS)[number];

/**
 * Cumulative counters kept in Redis, so they survive a restart and are shared
 * by every engine instance. `dropped` is what the PRD calls the lost-events count.
 */
@Injectable()
export class StatsService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
  ) {}

  /** Never throws: a counter must not take down the path that is being counted. */
  async add(counter: Counter, by = 1): Promise<void> {
    if (by === 0) return;
    await this.redis.hincrby(this.keys.stats, counter, by).catch(() => undefined);
  }

  async snapshot(): Promise<Record<Counter, number>> {
    const raw = await this.redis.hgetall(this.keys.stats);
    return Object.fromEntries(COUNTERS.map((c) => [c, Number(raw[c] ?? 0)])) as Record<Counter, number>;
  }
}
