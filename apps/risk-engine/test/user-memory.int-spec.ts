import { send, settled, type EventInput } from './support/events.js';
import { eventually } from './support/eventually.js';
import { internal } from './support/internal.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

let sent = 0;
async function deliver(t: TestEngine, ...events: EventInput[]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

/** In this file's policy one replay is enough to block a session. */
async function blockSession(t: TestEngine, sub: string | undefined, sid: string, ip = '203.0.113.7'): Promise<void> {
  await deliver(t, { sid, sub, ip, status: 401, reason: 'replay' });
}

const policy = {
  ...REFERENCE_POLICY,
  rules: { ...REFERENCE_POLICY.rules, replay: { enabled: true, points: 90, threshold: 1, windowSeconds: 60 } },
};

describe('memory of repeat offenders (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy);
  });
  afterAll(() => t.close());

  const restriction = (sub: string) => t.redis.get(`${t.redisPrefix}restrict:sub:${sub}`);
  const restrictions = async (sub: string) =>
    (await t.db.pool.query("SELECT sid, score, user_id FROM engine.incidents WHERE action = 'restrict_user' AND user_id = $1", [sub])).rows;

  it('restricts an account once enough of its sessions were blocked, whatever address they came from', async () => {
    await blockSession(t, 'auth0|mallory', 's_m1', '198.51.100.1');
    await blockSession(t, 'auth0|mallory', 's_m2', '198.51.100.2');
    expect(await restriction('auth0|mallory')).toBeNull();
    await blockSession(t, 'auth0|mallory', 's_m3', '198.51.100.3');
    expect(await restriction('auth0|mallory')).toBe('50');
    expect(await t.redis.ttl(`${t.redisPrefix}restrict:sub:auth0|mallory`)).toBeGreaterThan(86_000);
    await eventually(async () => {
      expect(await restrictions('auth0|mallory')).toEqual([{ sid: 's_m3', score: 50, user_id: 'auth0|mallory' }]);
    });
    const audited = await t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'restrict_user'");
    expect(audited.rows[0].content).toMatchObject({ sub: 'auth0|mallory', score: 50 });
  });

  it('starts a new session of a restricted account at the cap, so one strong offence blocks it', async () => {
    // Enumeration and repeated failures take 50: from 100 that leaves 50, from the cap of 50 it blocks.
    await deliver(t, ...Array.from({ length: 10 }, (_, i) => ({ sid: 's_m4', sub: 'auth0|mallory', status: 404, path: `/orders/${i}` })));
    expect(Number(await t.redis.get(`${t.redisPrefix}score:sid:s_m4`))).toBeLessThanOrEqual(20);
  });

  it('does not restrict anyone else', async () => {
    await blockSession(t, 'alice', 's_a1');
    expect(await restriction('alice')).toBeNull();
  });

  it('ignores events without a user', async () => {
    for (const sid of ['s_n1', 's_n2', 's_n3']) await blockSession(t, undefined, sid, '198.51.100.9');
    expect(await t.redis.keys(`${t.redisPrefix}restrict:*`)).toEqual([`${t.redisPrefix}restrict:sub:auth0|mallory`]);
  });

  const intent = { operator: 'ana', reason: 'checked with the owner' };
  const userBlocks = async () => (await internal(t, 'GET', '/blocks?kind=user')).body.items;
  const lift = (sub: string) => internal(t, 'DELETE', `/blocks/user/${encodeURIComponent(sub)}`, { body: intent });

  it('lists the restriction with the other blocks, linked to its incident', async () => {
    await eventually(async () => {
      expect(await userBlocks()).toMatchObject([
        { kind: 'user', value: 'auth0|mallory', source: 'engine', reason: 'blocked_sessions_of_one_user', releasedAt: null },
      ]);
    });
    const [block] = await userBlocks();
    expect((await internal(t, 'GET', `/incidents/${block.incidentId}`)).body).toMatchObject({ action: 'restrict_user' });
  });

  it('refuses to restrict a user by hand', async () => {
    const res = await internal(t, 'POST', '/blocks', { body: { ...intent, kind: 'user', value: 'alice' } });
    expect(res.status).toBe(400);
    expect(await restriction('alice')).toBeNull();
  });

  it('lifts a restriction, records who did it, and starts the count again', async () => {
    const res = await lift('auth0|mallory');
    expect([res.status, res.body]).toEqual([200, { released: true }]);
    expect(await restriction('auth0|mallory')).toBeNull();
    expect(await userBlocks()).toEqual([]);
    const audited = await t.db.pool.query("SELECT actor, content FROM engine.audit_log WHERE action = 'unblock'");
    expect(audited.rows).toMatchObject([{ actor: 'operator:ana', content: { kind: 'user', value: 'auth0|mallory' } }]);
    // One more blocked session is the first of a new count, not the next of the old one.
    await blockSession(t, 'auth0|mallory', 's_m5', '198.51.100.5');
    expect(await restriction('auth0|mallory')).toBeNull();
  });

  it('answers 404 when the user is not restricted, and keeps what was counted', async () => {
    for (const sid of ['s_b1', 's_b2']) await blockSession(t, 'bob', sid, '198.51.100.30');
    expect((await lift('bob')).status).toBe(404);
    await blockSession(t, 'bob', 's_b3', '198.51.100.30');
    expect(await restriction('bob')).toBe('50');
    expect((await lift('bob')).status).toBe(200);
  });

  it('lifts a restriction of a user whose id has spaces, slashes and accents', async () => {
    const sub = 'José Pérez/admin';
    for (const sid of ['s_j1', 's_j2', 's_j3']) await blockSession(t, sub, sid, '198.51.100.20');
    await eventually(async () => expect(await userBlocks()).toMatchObject([{ value: sub }]));
    expect((await lift(sub)).status).toBe(200);
    expect(await restriction(sub)).toBeNull();
  });
});

describe('memory of repeat offenders switched off (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, { ...policy, thresholds: { ...policy.thresholds, userBlockSessions: 0 } });
  });
  afterAll(() => t.close());

  it('never restricts an account', async () => {
    for (const sid of ['s_1', 's_2', 's_3']) await blockSession(t, 'mallory', sid);
    expect(await t.redis.keys(`${t.redisPrefix}restrict:*`)).toEqual([]);
  });
});
