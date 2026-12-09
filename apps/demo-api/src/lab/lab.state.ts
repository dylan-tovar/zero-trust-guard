import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../core/config/env.validation.js';

export interface SessionState {
  readonly score: number;
  readonly sessionBlockedSeconds: number | null;
}

/** Reads what the risk engine publishes for the SDK, so the lab can draw it. It never writes. */
@Injectable()
export class LabState implements OnModuleDestroy {
  private readonly redis: Redis;

  constructor(config: ConfigService<Env, true>) {
    this.redis = new Redis(config.get('REDIS_URL', { infer: true }), {
      keyPrefix: config.get('REDIS_KEY_PREFIX', { infer: true }),
      lazyConnect: true,
    });
  }

  async read(sid: string): Promise<SessionState> {
    const [score, sessionTtl] = await Promise.all([
      this.redis.get(`score:sid:${sid}`),
      this.redis.ttl(`block:sid:${sid}`),
    ]);
    // TTL answers -2 for a key that does not exist; the engine publishes no score for a clean session.
    const seconds = (ttl: number): number | null => (ttl > 0 ? ttl : null);
    return { score: score === null ? 100 : Number(score), sessionBlockedSeconds: seconds(sessionTtl) };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis.status !== 'wait') await this.redis.quit();
  }
}
