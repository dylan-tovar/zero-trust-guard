import { Global, Inject, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../core/config/env.validation.js';
import { Keys } from './keys.js';

export const REDIS = Symbol('REDIS');
export const KEYS = Symbol('KEYS');

/**
 * The engine works in the background, but a Redis outage must still surface
 * quickly (the heartbeat has to stop), so commands fail fast instead of queueing.
 */
export function createRedis(url: string): Redis {
  const client = new Redis(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
    connectTimeout: 3000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
  });
  // Without a listener an 'error' event would crash the process.
  client.on('error', () => undefined);
  return client;
}

/**
 * Resolves once the client is ready, or after `timeoutMs`. A client without an
 * offline queue would otherwise fail the first commands after boot. It never
 * rejects: a Redis that is down at boot must not stop the engine, the loops
 * keep trying and the heartbeat simply does not beat.
 */
export function waitUntilReady(client: Redis, timeoutMs = 5000): Promise<void> {
  if (client.status === 'ready') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs);
    function done() {
      clearTimeout(timer);
      client.off('ready', done);
      resolve();
    }
    client.once('ready', done);
  });
}

@Injectable()
class RedisShutdown implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }
}

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [ConfigService],
      useFactory: async (config: ConfigService<Env, true>) => {
        const client = createRedis(config.get('REDIS_URL', { infer: true }));
        await waitUntilReady(client);
        return client;
      },
    },
    {
      provide: KEYS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new Keys(config.get('REDIS_KEY_PREFIX', { infer: true })),
    },
    RedisShutdown,
  ],
  exports: [REDIS, KEYS],
})
export class RedisModule {}
