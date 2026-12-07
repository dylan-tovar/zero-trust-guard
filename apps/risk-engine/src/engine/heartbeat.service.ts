import { Inject, Injectable, OnApplicationBootstrap, BeforeApplicationShutdown } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Env } from '../core/config/env.validation.js';
import { Keys } from '../redis/keys.js';
import { KEYS, REDIS } from '../redis/redis.module.js';

/**
 * Tells the SDK the engine is alive: a key with a short TTL, renewed on a timer.
 * If the engine dies, or cannot reach Redis, the key expires on its own and the
 * SDK applies its engine-down policy. Starts only once the engine is ready to work.
 */
@Injectable()
export class HeartbeatService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private failing = false;

  constructor(
    private readonly config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.beat();
    this.timer = setInterval(() => void this.beat(), this.config.get('HEARTBEAT_INTERVAL_SECONDS', { infer: true }) * 1000);
    this.timer.unref();
  }

  async beat(): Promise<void> {
    try {
      await this.redis.set(this.keys.heartbeat, String(Date.now()), 'EX', this.config.get('HEARTBEAT_TTL_SECONDS', { infer: true }));
      if (this.failing) this.logger.log({ message: 'heartbeat recovered' });
      this.failing = false;
    } catch (error) {
      // Logged once per outage, not once per beat.
      if (!this.failing) this.logger.error({ message: 'heartbeat failed', error: (error as Error).message });
      this.failing = true;
    }
  }

  /** A clean stop says so immediately instead of leaving the SDK to wait for the key to expire. */
  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.redis.del(this.keys.heartbeat).catch(() => undefined);
  }
}
