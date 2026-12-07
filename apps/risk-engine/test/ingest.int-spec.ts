import { eventually } from './support/eventually.js';
import { bootTestEngine, ENGINE_KEY, type TestEngine } from './support/test-engine.js';

const ev = (id: string, extra: object = {}) =>
  JSON.stringify({ eventId: id, ts: '2026-12-05T15:00:01Z', sid: 's_81', ip: '203.0.113.7', method: 'GET', path: '/orders/42', status: 200, ...extra });

describe('POST /v1/events (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await bootTestEngine({ INGEST_MAX_BODY_BYTES: '4096' });
  });
  afterAll(() => t.close());

  const post = (body: string, headers: Record<string, string> = {}) =>
    fetch(`${t.baseUrl}/v1/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ENGINE_KEY}`, 'content-type': 'application/x-ndjson', ...headers },
      body,
    });
  const stats = async () => (await (await fetch(`${t.baseUrl}/v1/stats`, { headers: { authorization: `Bearer ${ENGINE_KEY}` } })).json()) as Record<string, number>;

  it('refuses a missing or wrong key and counts nothing', async () => {
    expect((await post(ev('x1'), { authorization: '' })).status).toBe(401);
    expect((await post(ev('x2'), { authorization: 'Bearer nope' })).status).toBe(401);
    expect((await post(ev('x3'), { authorization: ENGINE_KEY })).status).toBe(401);
    expect((await fetch(`${t.baseUrl}/v1/stats`)).status).toBe(401);
    expect((await stats()).received).toBe(0);
  });

  it('refuses a body that is not NDJSON', async () => {
    expect((await post(ev('x4'), { 'content-type': 'application/json' })).status).toBe(415);
  });

  it('refuses a body over the limit', async () => {
    expect((await post(`${ev('x5')}\n`.repeat(100))).status).toBe(413);
  });

  it('accepts valid lines, rejects and counts invalid ones, and never echoes their content', async () => {
    const res = await post(`${ev('a1')}\n{"eventId":"secret-token-value"}\nnot json\n${ev('a2')}\n`);
    const body = await res.json();
    expect([res.status, body.received, body.accepted, body.invalid]).toEqual([202, 4, 2, 2]);
    expect(body.errors).toEqual([{ line: 2, error: 'ts is required' }, { line: 3, error: 'not valid JSON' }]);
    expect(JSON.stringify(body)).not.toContain('secret-token-value');
    await eventually(async () => expect((await stats()).processed).toBe(2));
    expect((await stats()).invalid).toBe(2);
  });

  it('drops a repeated eventId: it is counted as a duplicate and not processed twice', async () => {
    const before = await stats();
    await post(`${ev('dup1')}\n${ev('dup1')}\n`);
    await post(ev('dup1'));
    await eventually(async () => {
      const now = await stats();
      expect([now.processed - before.processed, now.duplicates - before.duplicates]).toEqual([1, 2]);
    });
  });

  it('remembers an event id for the dedupe window only', async () => {
    await post(ev('ttl1'));
    await eventually(async () => expect(await t.redis.exists(`${t.redisPrefix}engine:seen:ttl1`)).toBe(1));
    expect(await t.redis.ttl(`${t.redisPrefix}engine:seen:ttl1`)).toBeGreaterThan(0);
  });

  it('answers 202 for an empty body', async () => {
    const res = await post('');
    expect([res.status, (await res.json()).received]).toEqual([202, 0]);
  });
});

describe('POST /v1/events under load (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await bootTestEngine({ INGEST_QUEUE_SIZE: '8' });
  });
  afterAll(() => t.close());

  it('sheds a batch that does not fit, answers 503 and counts the lost events', async () => {
    const body = Array.from({ length: 50 }, (_, i) => ev(`load${i}`, { sid: `s_${i}` })).join('\n');
    const res = await fetch(`${t.baseUrl}/v1/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ENGINE_KEY}`, 'content-type': 'application/x-ndjson' },
      body,
    });
    expect(res.status).toBe(503);
    const stats = (await (await fetch(`${t.baseUrl}/v1/stats`, { headers: { authorization: `Bearer ${ENGINE_KEY}` } })).json()) as Record<string, number>;
    expect([stats.received, stats.dropped, stats.processed]).toEqual([50, 50, 0]);
  });
});
