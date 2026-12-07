import { Controller, Get, Module, NotFoundException, Param } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ZERO_TRUST_EVENT_SINK, ZeroTrustModule, type FanOutEventSink } from '@dylantovar/zero-trust-guard';
import type { AddressInfo } from 'node:net';
import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { eventually } from './support/eventually.js';
import { bootTestEngine, ENGINE_KEY, type TestEngine } from './support/test-engine.js';

/** Like the demo's orders route: the SDK lets the request in, and the handler answers 404 for someone else's order. */
@Controller('orders')
class OrdersController {
  @Get(':id')
  one(@Param('id') id: string): never {
    throw new NotFoundException(`order ${id}`);
  }
}

async function bootApi(t: Pick<TestEngine, 'redisPrefix'>, engineUrl: string): Promise<{ app: INestApplication; baseUrl: string; sink: FanOutEventSink }> {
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

describe('the real SDK against the real engine (integration)', () => {
  let t: TestEngine;
  let api: Awaited<ReturnType<typeof bootApi>>;
  beforeAll(async () => {
    t = await bootTestEngine();
    // Blocks at a score of 50, which enumeration plus repeated failures reach; the defaults need a replay too.
    await t.app.get(PolicyRepository, { strict: false }).publish({ ...DEFAULT_POLICY, thresholds: { ...DEFAULT_POLICY.thresholds, blockBelow: 60 } }, 'test');
    await t.app.get(PolicyProvider, { strict: false }).refresh();
    api = await bootApi(t, t.baseUrl);
  });
  afterAll(async () => {
    await api.app.close();
    await t.close();
  });

  const getOrder = (sid: string, id: number) => fetch(`${api.baseUrl}/orders/${id}`, { headers: { 'x-sid': sid, 'user-agent': 'purple-bench/1' } });

  it('an enumerating session is scored from what its handler answered, blocked, and the SDK then refuses it', async () => {
    // The SDK itself never answers 404: the status in the events is the one the route handler chose.
    for (let id = 1; id <= 10; id += 1) expect((await getOrder('s_e2e', id)).status).toBe(404);
    await api.sink.engine!.flush();

    await eventually(async () => expect(await t.redis.exists(`${t.redisPrefix}block:sid:s_e2e`)).toBe(1));
    expect(await t.redis.get(`${t.redisPrefix}score:sid:s_e2e`)).toBe('50');

    // The next request: the SDK reads the block from Redis, no round trip to the engine.
    const refused = await getOrder('s_e2e', 11);
    expect([refused.status, await refused.json()]).toEqual([403, { error: 'forbidden', reason: 'blocked' }]);
  });

  it('records which rules did it, in PostgreSQL and in the audit log', async () => {
    await eventually(async () => {
      const { rows } = await t.db.pool.query("SELECT rules FROM engine.incidents WHERE sid = 's_e2e' AND action = 'block_session'");
      expect(rows[0].rules.map((r: { rule: string }) => r.rule).sort()).toEqual(['enumeration', 'repeatedFailures']);
    });
    expect((await t.db.pool.query("SELECT 1 FROM engine.audit_log WHERE action = 'block_session' AND content->>'sid' = 's_e2e'")).rowCount).toBe(1);
    expect((await t.db.pool.query("SELECT status FROM engine.sessions WHERE sid = 's_e2e'")).rows).toEqual([{ status: 'revoked' }]);
  });

  it('leaves other sessions alone', async () => {
    expect((await getOrder('s_bystander', 1)).status).toBe(404); // the handler's answer, not a block
    await api.sink.engine!.flush();
    await eventually(async () => expect((await t.db.pool.query("SELECT 1 FROM engine.incidents WHERE sid = 's_bystander'")).rowCount).toBe(0));
    expect(await t.redis.exists(`${t.redisPrefix}score:sid:s_bystander`)).toBe(0);
  });

  it('counts what it delivered', async () => {
    await api.sink.engine!.flush();
    expect(api.sink.engine!.stats()).toMatchObject({ dropped: 0, failedBatches: 0, buffered: 0 });
    expect(api.sink.engine!.stats().sent).toBeGreaterThanOrEqual(12);
  });
});

describe('an API whose risk engine is not there (integration)', () => {
  it('keeps answering, and counts the failed deliveries', async () => {
    const api = await bootApi({ redisPrefix: `engine-test-down-${Date.now()}:` }, 'http://127.0.0.1:1');
    try {
      expect((await fetch(`${api.baseUrl}/orders/1`, { headers: { 'x-sid': 's_x' } })).status).toBe(404);
      await api.sink.engine!.flush();
      expect(api.sink.engine!.stats()).toMatchObject({ sent: 0, dropped: 0, failedBatches: 1, buffered: 1 });
      expect((await fetch(`${api.baseUrl}/orders/2`, { headers: { 'x-sid': 's_x' } })).status).toBe(404);
    } finally {
      await api.app.close();
    }
  });
});
