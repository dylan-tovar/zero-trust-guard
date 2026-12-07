import { Controller, Get, Module, NotFoundException, Param } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ZERO_TRUST_EVENT_SINK, ZeroTrustModule, type FanOutEventSink } from '@dylantovar/zero-trust-guard';
import type { AddressInfo } from 'node:net';
import { ENGINE_KEY, type TestEngine } from './test-engine.js';

/** Like the demo's orders route: the SDK lets the request in, and the handler answers 404 for someone else's order. */
@Controller('orders')
class OrdersController {
  @Get(':id')
  one(@Param('id') id: string): never {
    throw new NotFoundException(`order ${id}`);
  }
}

export async function bootApi(t: Pick<TestEngine, 'redisPrefix'>, engineUrl: string): Promise<{ app: INestApplication; baseUrl: string; sink: FanOutEventSink }> {
  @Module({
    imports: [
      ZeroTrustModule.forRoot({
        mode: 'rate-limit',
        redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379', keyPrefix: t.redisPrefix },
        riskEngine: { url: engineUrl, apiKey: ENGINE_KEY },
        sessionId: (req) => req.headers['x-sid'] as string | undefined,
        rate: { limit: 10_000 },
      }),
    ],
    controllers: [OrdersController],
  })
  class ApiModule {}
  const moduleRef = await Test.createTestingModule({ imports: [ApiModule] }).compile();
  const app = moduleRef.createNestApplication();
  await app.listen(0, '127.0.0.1');
  return { app, baseUrl: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`, sink: app.get(ZERO_TRUST_EVENT_SINK) };
}

