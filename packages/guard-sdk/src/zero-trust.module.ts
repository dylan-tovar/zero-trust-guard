import { Inject, Logger, Module, type DynamicModule, type InjectionToken, type OnApplicationShutdown, type Provider } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { createRedisClient, RedisStateStore, waitUntilReady } from './adapters/redis-state.store';
import { JoseAccessTokenVerifier } from './adapters/jose-access-token.verifier';
import { ZERO_TRUST_OPTIONS, type ResolvedOptions, type ZeroTrustOptions } from './config/options';
import { validateOptions } from './config/validate-options';
import { ValidationPipeline } from './domain/pipeline';
import { ZERO_TRUST_EVENT_SINK, ZERO_TRUST_PIPELINE, ZERO_TRUST_REDIS } from './nest/tokens';
import { buildEventSink } from './nest/build-event-sink';
import { withEventStream } from './nest/with-event-stream';
import { withReadiness } from './nest/with-readiness';
import type { EventSink } from './ports/event-sink';
import { ZeroTrustGuard } from './zero-trust.guard';

/** Registration whose options need other providers, for example a `ConfigService` or a key loaded at boot. */
export interface ZeroTrustAsyncOptions {
  /** Modules that export what `inject` asks for. */
  readonly imports?: DynamicModule['imports'];
  readonly inject?: InjectionToken[];
  readonly useFactory: (...args: any[]) => ZeroTrustOptions | Promise<ZeroTrustOptions>;
}

const logger = new Logger('ZeroTrustModule');

@Module({})
export class ZeroTrustModule implements OnApplicationShutdown {
  constructor(
    @Inject(ZERO_TRUST_REDIS) private readonly redis: Redis,
    @Inject(ZERO_TRUST_EVENT_SINK) private readonly sink: EventSink,
  ) {}

  /** Validates the configuration at boot: a bad setup fails fast instead of at the first request. */
  static forRoot(options: ZeroTrustOptions): DynamicModule {
    const resolved = validateOptions(options);
    logger.log(`loaded in ${resolved.mode} mode`);
    return ZeroTrustModule.assemble({ provide: ZERO_TRUST_OPTIONS, useValue: resolved });
  }

  /** Same validation as `forRoot`, run when the application boots and the factory's dependencies exist. */
  static forRootAsync(options: ZeroTrustAsyncOptions): DynamicModule {
    return ZeroTrustModule.assemble(
      {
        provide: ZERO_TRUST_OPTIONS,
        inject: options.inject ?? [],
        useFactory: async (...args: unknown[]): Promise<ResolvedOptions> => {
          const resolved = validateOptions(await options.useFactory(...args));
          logger.log(`loaded in ${resolved.mode} mode`);
          return resolved;
        },
      },
      options.imports,
    );
  }

  private static assemble(optionsProvider: Provider, imports: DynamicModule['imports'] = []): DynamicModule {
    return {
      module: ZeroTrustModule,
      imports,
      providers: [
        optionsProvider,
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
          useFactory: (o: ResolvedOptions, redis: Redis) => withEventStream(withReadiness(buildEventSink(o), redis, o), redis, o),
          inject: [ZERO_TRUST_OPTIONS, ZERO_TRUST_REDIS],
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
    // Events still buffered for the risk engine get one last bounded try before Redis goes away.
    // Tolerates a sink whose `close` is synchronous or throws: Redis must still be released.
    await Promise.resolve()
      .then(() => this.sink.close?.())
      .catch(() => undefined);
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
