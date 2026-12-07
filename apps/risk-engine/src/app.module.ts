import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { WinstonModule } from 'nest-winston';
import { AuditModule } from './audit/audit.module.js';
import { Env, validateEnv } from './core/config/env.validation.js';
import { CorrelationIdMiddleware } from './core/logging/correlation-id.middleware.js';
import { winstonOptions } from './core/logging/winston.config.js';
import { EngineModule } from './engine/engine.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IngestModule } from './ingest/ingest.module.js';
import { InternalModule } from './internal/internal.module.js';
import { RedisModule } from './redis/redis.module.js';

/**
 * `ConfigModule.forRoot()` reads and validates the environment when it is called, so the module is built by
 * a function: the process builds it once, and a test that boots several engines builds one per engine.
 */
export function buildAppModule() {
  @Module({
    imports: [
      // The app's own .env wins; the repository root's .env is the fallback. The process environment beats both.
      ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'], validate: validateEnv }),
      WinstonModule.forRootAsync({
        inject: [ConfigService],
        useFactory: (config: ConfigService<Env, true>) =>
          winstonOptions(config.get('LOG_LEVEL', { infer: true }), config.get('NODE_ENV', { infer: true }) === 'test'),
      }),
      DatabaseModule,
      RedisModule,
      AuditModule,
      EngineModule,
      IngestModule,
      InternalModule,
    ],
    controllers: [HealthController],
  })
  class AppModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
      consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
    }
  }
  return AppModule;
}

export const AppModule = buildAppModule();
