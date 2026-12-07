import { DynamicModule, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { createRedisClient, RedisStateStore, waitUntilReady } from './adapters/redis-state.store';
import { JoseAccessTokenVerifier } from './adapters/jose-access-token.verifier';
import { LoggerEventSink } from './adapters/logger-event.sink';
import { ZERO_TRUST_OPTIONS, type ResolvedOptions, type ZeroTrustOptions } from './config/options';
import { validateOptions } from './config/validate-options';
import { ValidationPipeline } from './domain/pipeline';
import { ZERO_TRUST_EVENT_SINK, ZERO_TRUST_PIPELINE, ZERO_TRUST_REDIS } from './nest/tokens';
import { ZeroTrustGuard } from './zero-trust.guard';

@Module({})
export class ZeroTrustModule implements OnApplicationShutdown {
  constructor(@Inject(ZERO_TRUST_REDIS) private readonly redis: Redis) {}

  /** Validates the configuration at boot: a bad setup fails fast instead of at the first request. */
  static forRoot(options: ZeroTrustOptions): DynamicModule {
    const resolved = validateOptions(options);
    const logger = new Logger(ZeroTrustModule.name);
    logger.log(`loaded in ${resolved.mode} mode`);

    return {
      module: ZeroTrustModule,
      providers: [
        { provide: ZERO_TRUST_OPTIONS, useValue: resolved },
        {
          provide: ZERO_TRUST_REDIS,
          useFactory: async (o: ResolvedOptions) => {
            const client = createRedisClient(o.redis.url);
            client.on('ready', () => logger.log('connected to Redis'));
            client.on('close', () => logger.warn('Redis connection closed'));
            // Bounded wait: if Redis is down at boot the app still starts and
            // every request follows the failure policy.
            if (!(await waitUntilReady(client))) logger.warn('Redis not ready yet; continuing to start');
            return client;
          },
          inject: [ZERO_TRUST_OPTIONS],
        },
        {
          provide: ZERO_TRUST_EVENT_SINK,
          useFactory: (o: ResolvedOptions) => o.eventSink ?? new LoggerEventSink(),
          inject: [ZERO_TRUST_OPTIONS],
        },
        {
          provide: ZERO_TRUST_PIPELINE,
          useFactory: (o: ResolvedOptions, redis: Redis) =>
            new ValidationPipeline({
              options: o,
              store: new RedisStateStore(redis, o.redis.keyPrefix),
              tokens: o.accessToken ? new JoseAccessTokenVerifier(o) : undefined,
            }),
          inject: [ZERO_TRUST_OPTIONS, ZERO_TRUST_REDIS],
        },
        ZeroTrustGuard,
        { provide: APP_GUARD, useExisting: ZeroTrustGuard },
      ],
      exports: [ZERO_TRUST_OPTIONS, ZeroTrustGuard],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
