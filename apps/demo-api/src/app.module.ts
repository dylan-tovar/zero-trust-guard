import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';
import { WinstonModule } from 'nest-winston';
import { Env, validateEnv } from './core/config/env.validation.js';
import { HttpExceptionFilter } from './core/exceptions/http-exception.filter.js';
import { CorrelationIdMiddleware } from './core/logging/correlation-id.middleware.js';
import { LoggingInterceptor } from './core/logging/logging.interceptor.js';
import { winstonOptions } from './core/logging/winston.config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    WinstonModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        winstonOptions(config.get('LOG_LEVEL', { infer: true }), config.get('NODE_ENV', { infer: true }) === 'test'),
    }),
    DatabaseModule,
    // The SDK has no async registration yet, so this one value is read here.
    // Phase 0 mode: the SDK is loaded but never rejects a request.
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    }),
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
  }
}
