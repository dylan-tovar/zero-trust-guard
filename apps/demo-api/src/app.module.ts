import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Phase 0: the SDK is loaded but never rejects a request.
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    }),
  ],
  controllers: [HealthController],
})
export class AppModule {}
