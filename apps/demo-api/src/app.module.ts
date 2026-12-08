import { MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';
import { WinstonModule } from 'nest-winston';
import { Env, validateEnv } from './core/config/env.validation.js';
import { HttpExceptionFilter } from './core/exceptions/http-exception.filter.js';
import { CorrelationIdMiddleware } from './core/logging/correlation-id.middleware.js';
import { LoggingInterceptor } from './core/logging/logging.interceptor.js';
import { winstonOptions } from './core/logging/winston.config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { labModules } from './lab/lab.module.js';
import { ACCESS_TOKEN_KEYS, type AccessTokenKeys } from './modules/auth/access-token-keys.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { TransfersModule } from './modules/transfers/transfers.module.js';

// The guard in front of every route. The key that verifies tokens is the public half of the one the demo signs with.
// ZERO_TRUST_DISABLED exists only for purple-bench's latency baseline; `validateEnv` refuses it in production.
if (process.env.ZERO_TRUST_DISABLED === 'true') console.warn('ZERO_TRUST_DISABLED=true: the demo is running WITHOUT the guard');

const zeroTrust =
  process.env.ZERO_TRUST_DISABLED === 'true'
    ? []
    : [
      ZeroTrustModule.forRootAsync({
        imports: [AuthModule],
        inject: [ConfigService, ACCESS_TOKEN_KEYS],
        useFactory: (config: ConfigService<Env, true>, keys: AccessTokenKeys) => ({
          mode: config.get('ZERO_TRUST_MODE', { infer: true }),
          redis: { url: config.get('REDIS_URL', { infer: true }), keyPrefix: config.get('REDIS_KEY_PREFIX', { infer: true }) },
          riskEngine: { url: config.get('ENGINE_URL', { infer: true }) ?? '', apiKey: config.get('ENGINE_KEY', { infer: true }) ?? '' },
          publicOrigin: config.get('PUBLIC_ORIGIN', { infer: true }),
          onEngineDown: config.get('ZERO_TRUST_ON_ENGINE_DOWN', { infer: true }),
          rate: { limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) },
          accessToken: {
            issuer: config.get('ACCESS_TOKEN_ISSUER', { infer: true }),
            audience: config.get('ACCESS_TOKEN_AUDIENCE', { infer: true }),
            key: keys.publicKey,
          },
        }),
      }),
    ];

@Module({
  imports: [
    // The app's own .env wins; the repository root's .env is the fallback, so the root quick start works.
    // Variables already in the process environment beat both.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../../.env'], validate: validateEnv }),
    WinstonModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        winstonOptions(config.get('LOG_LEVEL', { infer: true }), config.get('NODE_ENV', { infer: true }) === 'test'),
    }),
    DatabaseModule,
    AuthModule,
    ProductsModule,
    OrdersModule,
    TransfersModule,
    ...zeroTrust,
    ...labModules(process.env.NODE_ENV),
  ],
  controllers: [HealthController],
  providers: [
    // Unknown fields are rejected with 400 before they reach any service. Registered here,
    // not in main.ts, so every way of booting the app (including tests) gets it.
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }) },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
  }
}
