import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { RedisRuleSignals } from '../src/adapters/redis/rule-signals.js';
import { ScoreStore } from '../src/adapters/redis/score-store.js';
import { AuditVerifier } from '../src/audit/audit-verifier.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { sessionShareId } from '../src/domain/rules.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { eventually } from './support/eventually.js';
import { drained, send } from './support/events.js';
import { internal } from './support/internal.js';
import { bootApi } from './support/sdk-api.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

const intent = { operator: 'ana', reason: 'checked with the owner' };

describe('internal API: blocks (integration)', () => {
  let t: TestEngine;
  let api: Awaited<ReturnType<typeof bootApi>>;
  beforeAll(async () => {
    t = await bootTestEngine();
    await t.app.get(PolicyRepository, { strict: false }).publish({ ...DEFAULT_POLICY, thresholds: { ...DEFAULT_POLICY.thresholds, blockBelow: 60 } }, 'test');
    await t.app.get(PolicyProvider, { strict: false }).refresh();
    api = await bootApi(t, t.baseUrl);
  });
  afterAll(async () => {
    await api.app.close();
    await t.close();
  });

  const getOrder = (sid: string, id: number) =>
    fetch(`${api.baseUrl}/orders/${id}`, { headers: { 'x-sid': sid, 'user-agent': 'purple-bench/1' } });
  const enumerateUntilBlocked = async (sid: string) => {
    for (let id = 1; id <= 10; id += 1) await getOrder(sid, id);
    await api.sink.engine!.flush();
    await eventually(async () => expect(await t.redis.exists(`${t.redisPrefix}block:sid:${sid}`)).toBe(1));
    await eventually(async () => expect((await internal(t, 'GET', '/blocks')).body.items.some((b: { value: string }) => b.value === sid)).toBe(true));
  };
  const status = async (sid: string) => (await getOrder(sid, 99)).status;
  const blockReason = async (sid: string) => {
    const res = await getOrder(sid, 99);
    return res.status === 403 ? ((await res.json()) as { reason: string }).reason : res.status;
  };

  it('requires the console key', async () => {
    for (const [method, path] of [['GET', '/blocks'], ['POST', '/blocks'], ['DELETE', '/blocks/session/x']] as const) {
      expect((await internal(t, method, path, { key: null, body: method === 'GET' ? undefined : intent })).status).toBe(401);
    }
  });

  it('lists a block the engine applied, with its reason, expiry and incident', async () => {
    await enumerateUntilBlocked('s_auto');
    const { body } = await internal(t, 'GET', '/blocks?kind=session');
    const block = body.items.find((b: { value: string }) => b.value === 's_auto');
    expect(block).toMatchObject({ kind: 'session', source: 'engine', reason: 'score_below_threshold', operator: null, releasedAt: null });
    expect(new Date(block.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const incident = (await internal(t, 'GET', `/incidents/${block.incidentId}`)).body;
    expect(incident).toMatchObject({ sid: 's_auto', action: 'block_session' });
  });

  it('CON-02: after unblocking, the next request of the session is no longer refused for being blocked', async () => {
    expect(await blockReason('s_auto')).toBe('blocked');
    const res = await internal(t, 'DELETE', '/blocks/session/s_auto', { body: intent });
    expect([res.status, res.body]).toEqual([200, { released: true }]);

    expect(await status('s_auto')).toBe(404); // the handler answers again: the SDK let it through
    expect(await t.redis.get(`${t.redisPrefix}score:sid:s_auto`)).toBeNull();
    const { rows } = await t.db.pool.query("SELECT status, revoke_reason, released_by, release_reason FROM engine.sessions WHERE sid = 's_auto'");
    expect(rows).toEqual([{ status: 'released', revoke_reason: 'score_below_threshold', released_by: 'ana', release_reason: 'checked with the owner' }]);
    expect((await internal(t, 'GET', '/blocks')).body.items.some((b: { value: string }) => b.value === 's_auto')).toBe(false);
  });

  it('records the unblock in the audit log with who and why, and the chain still verifies', async () => {
    const { rows } = await t.db.pool.query("SELECT actor, content FROM engine.audit_log WHERE action = 'unblock'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor: 'operator:ana', content: { kind: 'session', value: 's_auto', reason: 'checked with the owner', sessionReleased: true } });
    expect(await t.app.get(AuditVerifier, { strict: false }).verify()).toMatchObject({ ok: true });
  });

  it('a released session that offends again is blocked again', async () => {
    await enumerateUntilBlocked('s_auto');
    expect(await blockReason('s_auto')).toBe('blocked');
    await eventually(async () =>
      expect((await t.db.pool.query("SELECT status FROM engine.sessions WHERE sid = 's_auto'")).rows).toEqual([{ status: 'revoked' }]),
    );
  });

  it("releasing a session also forgets its own share of the account's enumeration", async () => {
    const signals = t.app.get(RedisRuleSignals, { strict: false });
    const refuse = (path: string) => signals.distinct('accountEnumeration', sessionShareId('s_share'), path, 60);
    for (const id of [1, 2, 3]) await refuse(`/orders/${id}`);
    await t.app.get(ScoreStore, { strict: false }).releaseSession('s_share');
    expect(await refuse('/orders/4')).toBe(1);
  });

  it('answers 404 when there is nothing to unblock, and writes nothing', async () => {
    const before = (await t.db.pool.query('SELECT count(*) FROM engine.audit_log')).rows[0].count;
    expect((await internal(t, 'DELETE', '/blocks/session/never-seen', { body: intent })).status).toBe(404);
    expect((await internal(t, 'DELETE', '/blocks/ip/198.51.100.77', { body: intent })).status).toBe(404);
    expect((await t.db.pool.query('SELECT count(*) FROM engine.audit_log')).rows[0].count).toBe(before);
  });

  it('refuses a write without operator or reason, a bad target and a bad ttl', async () => {
    expect((await internal(t, 'DELETE', '/blocks/session/s_auto', { body: { operator: 'ana' } })).status).toBe(400);
    expect((await internal(t, 'DELETE', '/blocks/session/s_auto')).status).toBe(400);
    expect((await internal(t, 'DELETE', '/blocks/other/x', { body: intent })).status).toBe(400);
    expect((await internal(t, 'DELETE', '/blocks/ip/not-an-ip', { body: intent })).status).toBe(400);
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'ip', value: '203.0.113.9', ttlSeconds: 5 } })).status).toBe(400);
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'session', value: 'has space' } })).status).toBe(400);
    expect((await internal(t, 'POST', '/blocks', { body: { kind: 'ip', value: '203.0.113.9' } })).status).toBe(400);
  });

  it('CON-03: an address blocked by hand is refused by the SDK, and can be released', async () => {
    expect(await status('s_clean')).toBe(404);
    // The test API sees every request coming from the loopback address, so that is the one to block.
    const made = await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'ip', value: '127.0.0.1', ttlSeconds: 600 } });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: 'ip', value: '127.0.0.1', source: 'manual', operator: 'ana', reason: intent.reason });
    expect(await t.redis.ttl(`${t.redisPrefix}block:ip:127.0.0.1`)).toBeGreaterThan(590);

    expect(await blockReason('s_clean')).toBe('blocked');
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'ip', value: '127.0.0.1' } })).status).toBe(409);

    expect((await internal(t, 'DELETE', '/blocks/ip/127.0.0.1', { body: intent })).status).toBe(200);
    expect(await status('s_clean')).toBe(404);
  });

  it('a session blocked by hand is refused, left alone by the engine, and can be released', async () => {
    const made = await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'session', value: 's_manual' } });
    expect(made.status).toBe(201);
    expect(await blockReason('s_manual')).toBe('blocked');
    expect((await t.db.pool.query("SELECT status, revoke_reason FROM engine.sessions WHERE sid = 's_manual'")).rows).toEqual([
      { status: 'revoked', revoke_reason: 'manual_block' },
    ]);
    // The engine must not score a session an operator blocked: an enumerating burst changes nothing.
    expect((await send(t, ...Array.from({ length: 10 }, (_, i) => ({ sid: 's_manual', path: `/orders/${i}`, status: 404 })))).status).toBe(202);
    // Every event of the burst, before releasing: one processed afterwards would block the session again.
    await drained(t);
    expect(await t.redis.get(`${t.redisPrefix}score:sid:s_manual`)).toBeNull();

    expect((await internal(t, 'DELETE', '/blocks/session/s_manual', { body: intent })).status).toBe(200);
    expect(await status('s_manual')).toBe(404);
  });

  it('answers 409 for a second block of the same session', async () => {
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'session', value: 's_twice' } })).status).toBe(201);
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'session', value: 's_twice' } })).status).toBe(409);
  });

  it('lets only one of several simultaneous blocks of the same target through', async () => {
    const attempt = () => internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'session', value: 's_race' } });
    const results = await Promise.all([attempt(), attempt(), attempt()]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409, 409]);
    expect((await t.db.pool.query("SELECT count(*)::int AS n FROM engine.blocks WHERE value = 's_race' AND released_at IS NULL")).rows[0].n).toBe(1);
    expect((await t.db.pool.query("SELECT count(*)::int AS n FROM engine.audit_log WHERE action = 'manual_block' AND content->>'value' = 's_race'")).rows[0].n).toBe(1);
  });

  it('does not let a block be applied by hand to an address in the allowlist', async () => {
    const repository = t.app.get(PolicyRepository, { strict: false });
    const active = await repository.active();
    await repository.publish({ rules: active.rules, thresholds: active.thresholds, allowlist: { ips: ['192.0.2.10'] } }, 'test');
    await t.app.get(PolicyProvider, { strict: false }).refresh();
    expect((await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'ip', value: '192.0.2.10' } })).status).toBe(409);
    expect(await t.redis.exists(`${t.redisPrefix}block:ip:192.0.2.10`)).toBe(0);
  });

  it('pages through the blocks in force', async () => {
    const first = (await internal(t, 'GET', '/blocks?limit=1')).body;
    expect(first.items).toHaveLength(1);
    expect(first.nextBefore).toBe(first.items[0].id);
    const second = (await internal(t, 'GET', `/blocks?limit=1&before=${first.nextBefore}`)).body;
    expect(second.items[0].id).toBeLessThan(first.items[0].id);
  });
});
