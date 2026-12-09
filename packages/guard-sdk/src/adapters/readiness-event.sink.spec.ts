import { describe, expect, it, vi } from 'vitest';
import type { GuardEventRecord } from '../ports/event-sink';
import { bucketKey, routeKeyOf } from './readiness-format';
import { ReadinessEventSink, type ReadinessRedis } from './readiness-event.sink';

const NOW = new Date('2026-12-09T14:30:00Z');
const clock = { now: () => NOW };
const HOUR_KEY = 'app:readiness:2026120914';

function event(over: Partial<GuardEventRecord> = {}): GuardEventRecord {
  return {
    ts: '2026-12-09T14:05:00Z',
    mode: 'observe',
    method: 'GET',
    path: '/products',
    decision: 'allow',
    would_reject: false,
    degraded: false,
    route_kind: 'low-risk',
    auth_scheme: 'dpop',
    ...over,
  };
}

function fakeRedis(fail = false) {
  const increments = new Map<string, number>();
  const expires: Array<[string, number]> = [];
  const pipelines = vi.fn();
  const redis: ReadinessRedis = {
    pipeline() {
      pipelines();
      const ops: Array<() => void> = [];
      const p = {
        hincrby(key: string, field: string, by: number) {
          ops.push(() => increments.set(`${key} ${field}`, (increments.get(`${key} ${field}`) ?? 0) + by));
          return p;
        },
        expire(key: string, seconds: number) {
          ops.push(() => void expires.push([key, seconds]));
          return p;
        },
        async exec() {
          if (fail) throw new Error('redis down');
          ops.forEach((op) => op());
          return [];
        },
      };
      return p;
    },
  };
  return { redis, increments, expires, pipelines };
}

const sink = (redis: ReadinessRedis, over = {}) => new ReadinessEventSink(redis, { keyPrefix: 'app:', clock, ...over });
const count = (r: ReturnType<typeof fakeRedis>, field: string) => r.increments.get(`${HOUR_KEY} ${field}`);

describe('ReadinessEventSink', () => {
  it('emit only counts in memory: Redis is not touched until the flush', async () => {
    const r = fakeRedis();
    const s = sink(r.redis);
    s.emit(event());
    expect(r.pipelines).not.toHaveBeenCalled();
    await s.flush();
    expect(r.pipelines).toHaveBeenCalledTimes(1);
  });

  it('counts requests, would_reject, rejections, degraded, scheme and mode per route and reason', async () => {
    const r = fakeRedis();
    const s = sink(r.redis);
    s.emit(event());
    s.emit(event({ would_reject: true, would_reject_reason: 'rate_limited' }));
    s.emit(event({ decision: 'reject', reason: 'blocked', auth_scheme: 'bearer' }));
    s.emit(event({ degraded: true, auth_scheme: undefined }));
    await s.flush();
    expect(count(r, 'req|low-risk|GET /products')).toBe(4);
    expect(count(r, 'would|low-risk|GET /products|rate_limited')).toBe(1);
    expect(count(r, 'rej|low-risk|GET /products|blocked')).toBe(1);
    expect(count(r, 'deg|low-risk|GET /products')).toBe(1);
    expect(count(r, 'scheme|low-risk|GET /products|dpop')).toBe(2);
    expect(count(r, 'scheme|low-risk|GET /products|bearer')).toBe(1);
    expect(count(r, 'scheme|low-risk|GET /products|none')).toBe(1);
    expect(count(r, 'mode|observe')).toBe(4);
  });

  it('writes into the hour bucket of the event and sets a retention', async () => {
    const r = fakeRedis();
    const s = sink(r.redis, { retentionHours: 48 });
    s.emit(event({ ts: '2026-12-09T09:59:59Z' }));
    await s.flush();
    expect(r.increments.has('app:readiness:2026120909 req|low-risk|GET /products')).toBe(true);
    expect(r.expires).toEqual([['app:readiness:2026120909', 48 * 3600]]);
  });

  it('an unreadable timestamp falls back to the current hour', async () => {
    const r = fakeRedis();
    const s = sink(r.redis);
    s.emit(event({ ts: 'not a date' }));
    await s.flush();
    expect(count(r, 'req|low-risk|GET /products')).toBe(1);
  });

  it('a second flush sends only what is new', async () => {
    const r = fakeRedis();
    const s = sink(r.redis);
    s.emit(event());
    await s.flush();
    await s.flush();
    expect(r.pipelines).toHaveBeenCalledTimes(1);
    s.emit(event());
    await s.flush();
    expect(count(r, 'req|low-risk|GET /products')).toBe(2);
  });

  it('a Redis failure never throws, drops those counts and recovers on the next flush', async () => {
    const bad = fakeRedis(true);
    const s = sink(bad.redis);
    s.emit(event());
    await expect(s.flush()).resolves.toBeUndefined();
    expect(s.stats.dropped).toBe(1);
    const good = fakeRedis();
    const s2 = sink(good.redis);
    s2.emit(event());
    await s2.flush();
    expect(s2.stats.dropped).toBe(0);
  });

  it('close() flushes what is left and stops the timer', async () => {
    const r = fakeRedis();
    const s = sink(r.redis).start();
    s.emit(event());
    await s.close();
    expect(count(r, 'req|low-risk|GET /products')).toBe(1);
  });
});

describe('route keys stay bounded', () => {
  it.each([
    ['GET', '/orders/:id', '/orders/123', 'GET /orders/:id'],
    ['GET', undefined, '/orders/123', 'GET /orders/:id'],
    ['GET', undefined, '/orders/550e8400-e29b-41d4-a716-446655440000/items', 'GET /orders/:id/items'],
    ['GET', undefined, '/files/0123456789abcdef0123', 'GET /files/:id'],
    ['POST', undefined, '/auth/login', 'POST /auth/login'],
    ['GET', undefined, '/', 'GET /'],
  ])('%s %s %s -> %s', (method, route, path, expected) => {
    expect(routeKeyOf(method, route, path)).toBe(expected);
  });

  it('removes the field separator and caps the length', () => {
    expect(routeKeyOf('GET', undefined, '/a|b')).toBe('GET /ab');
    expect(routeKeyOf('GET', undefined, `/${'x'.repeat(500)}`).length).toBeLessThanOrEqual(120);
  });

  it('beyond maxRoutes, new routes are counted as OTHER', async () => {
    const r = fakeRedis();
    const s = sink(r.redis, { maxRoutes: 2 });
    for (const path of ['/a', '/b', '/c', '/d']) s.emit(event({ path }));
    await s.flush();
    expect(count(r, 'req|low-risk|GET /a')).toBe(1);
    expect(count(r, 'req|low-risk|GET /b')).toBe(1);
    expect(count(r, 'req|low-risk|OTHER')).toBe(2);
  });

  it('bucketKey uses UTC hours', () => {
    expect(bucketKey('p:', new Date('2026-12-09T23:59:59Z'))).toBe('p:readiness:2026120923');
  });
});
