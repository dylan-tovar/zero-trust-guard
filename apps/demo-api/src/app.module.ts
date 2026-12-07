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
import { AuthModule } from './modules/auth/auth.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { TransfersModule } from './modules/transfers/transfers.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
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
    // The SDK has no async registration yet, so this one value is read here.
    // Phase 0 mode: the SDK is loaded but never rejects a request.
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    }),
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
