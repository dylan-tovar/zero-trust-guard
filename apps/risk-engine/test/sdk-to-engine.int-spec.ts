import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { eventually } from './support/eventually.js';
import { bootApi } from './support/sdk-api.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

describe('the real SDK against the real engine (integration)', () => {
  let t: TestEngine;
  let api: Awaited<ReturnType<typeof bootApi>>;
  beforeAll(async () => {
    t = await bootTestEngine({}, REFERENCE_POLICY);
    // Blocks at a score of 50, which enumeration plus repeated failures reach; these weights need a replay too.
    await t.app.get(PolicyRepository, { strict: false }).publish({ ...REFERENCE_POLICY, thresholds: { ...REFERENCE_POLICY.thresholds, blockBelow: 60 } }, 'test');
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
