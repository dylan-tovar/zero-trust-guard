import { send, settled } from './support/events.js';
import { internal } from './support/internal.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, ENGINE_KEY, type TestEngine } from './support/test-engine.js';

const enumerate = (sid: string, n: number, ip = '203.0.113.7') =>
  Array.from({ length: n }, (_, i) => ({ sid, ip, path: `/orders/${i + 1}`, status: 404, reason: 'not_owner' }));

describe('internal API: authentication and incidents (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await bootTestEngine({}, REFERENCE_POLICY);
    expect((await send(t, ...enumerate('s_one', 10), ...enumerate('s_two', 10, '198.51.100.9'))).status).toBe(202);
    await settled(t, 20);
  });
  afterAll(() => t.close());

  it.each([
    ['no key', null],
    ['a wrong key', 'wrong-key-wrong-key-wrong-key'],
    ["the SDK's engine key", ENGINE_KEY],
  ])('answers 401 with %s', async (_name, key) => {
    for (const path of ['/incidents', '/incidents/1']) expect((await internal(t, 'GET', path, { key })).status).toBe(401);
  });

  it('lists incidents with the rules that took points, newest first', async () => {
    const { status, body } = await internal(t, 'GET', '/incidents');
    expect(status).toBe(200);
    expect(body.items.map((i: { sid: string }) => i.sid)).toEqual(['s_two', 's_one']);
    expect(body.items[0]).toMatchObject({ action: 'penalize', score: 50, ip: '198.51.100.9' });
    expect(body.items[0].rules.map((r: { rule: string }) => r.rule).sort()).toEqual(['enumeration', 'repeatedFailures']);
    expect(body.nextBefore).toBeUndefined();
  });

  it('filters by session, address and action', async () => {
    expect((await internal(t, 'GET', '/incidents?sid=s_one')).body.items).toHaveLength(1);
    expect((await internal(t, 'GET', '/incidents?ip=198.51.100.9')).body.items[0].sid).toBe('s_two');
    expect((await internal(t, 'GET', '/incidents?action=block_session')).body.items).toEqual([]);
    expect((await internal(t, 'GET', '/incidents?from=2999-01-01T00:00:00Z')).body.items).toEqual([]);
  });

  it('pages with a cursor', async () => {
    const first = (await internal(t, 'GET', '/incidents?limit=1')).body;
    expect(first.items).toHaveLength(1);
    expect(first.nextBefore).toBe(first.items[0].id);
    const second = (await internal(t, 'GET', `/incidents?limit=1&before=${first.nextBefore}`)).body;
    expect(second.items[0].sid).toBe('s_one');
    expect(second.nextBefore).toBeUndefined();
  });

  it('opens one incident, and answers 404 for an unknown or malformed id', async () => {
    const id = (await internal(t, 'GET', '/incidents?sid=s_one')).body.items[0].id;
    expect((await internal(t, 'GET', `/incidents/${id}`)).body).toMatchObject({ id, sid: 's_one' });
    expect((await internal(t, 'GET', '/incidents/999999')).status).toBe(404);
    expect((await internal(t, 'GET', '/incidents/abc')).status).toBe(404);
  });

  it.each(['limit=0', 'limit=201', 'limit=x', 'action=nope', 'from=yesterday', 'before=-1', 'sid=a&sid=b', 'sid=%00'])('answers 400 for ?%s', async (qs) => {
    expect((await internal(t, 'GET', `/incidents?${qs}`)).status).toBe(400);
  });

  it('does not treat SQL in a filter as SQL', async () => {
    const { status, body } = await internal(t, 'GET', `/incidents?sid=${encodeURIComponent("x' OR '1'='1")}`);
    expect(status).toBe(200);
    expect(body.items).toEqual([]);
  });
});

describe('internal API without a console key (integration)', () => {
  it('refuses everyone, whatever they send', async () => {
    const t = await bootTestEngine({ CONSOLE_KEY: '' });
    try {
      for (const key of [null, '', 'anything-at-all', ENGINE_KEY]) expect((await internal(t, 'GET', '/incidents', { key })).status).toBe(401);
    } finally {
      await t.close();
    }
  });
});
