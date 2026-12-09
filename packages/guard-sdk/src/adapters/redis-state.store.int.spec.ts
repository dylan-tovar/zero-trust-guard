import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { StateUnavailableError } from '../ports/state-store';
import { createRedisClient, RedisStateStore, waitUntilReady } from './redis-state.store';

const URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const prefix = `zt-test-${randomUUID()}:`;
const rate = { limit: 1000, windowSeconds: 60 };

let redis: Redis;
let store: RedisStateStore;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const keys = () => redis.keys(`${prefix}*`);
const ids = (n: number) => Array.from({ length: n }, () => randomUUID());

async function cleanup() {
  const all = await keys();
  if (all.length) await redis.del(...all);
}

beforeAll(async () => {
  redis = createRedisClient(URL);
  await new Promise<void>((resolve) => (redis.status === 'ready' ? resolve() : redis.once('ready', () => resolve())));
  store = new RedisStateStore(redis, prefix);
});
afterEach(cleanup);
afterAll(async () => {
  await cleanup();
  redis.disconnect();
});

describe('RedisStateStore (real Redis)', () => {
  it('returns ok with no score and a dead engine on empty state', async () => {
    expect(await store.checkAndRecord({ ip: '1.1.1.1', sid: 's1', rate, jtiTtlSeconds: 150 })).toEqual({
      status: 'ok',
      score: null,
      engineAlive: false,
    });
  });

  it('reads the restriction the engine set on the account, and only for that account', async () => {
    await redis.set(`${prefix}restrict:sub:auth0|42`, '50', 'EX', 30);
    const input = { ip: '1.1.1.1', sid: 's1', rate, jtiTtlSeconds: 150 };
    expect(await store.checkAndRecord({ ...input, sub: 'auth0|42' })).toMatchObject({ status: 'ok', restrictedScore: 50 });
    expect(await store.checkAndRecord({ ...input, sub: 'someone-else' })).not.toHaveProperty('restrictedScore');
    expect(await store.checkAndRecord(input)).not.toHaveProperty('restrictedScore');
  });

  it('reads the score and the heartbeat published by the engine', async () => {
    await redis.set(`${prefix}score:sid:s1`, '42');
    await redis.set(`${prefix}engine:heartbeat`, '1', 'EX', 30);
    expect(await store.checkAndRecord({ ip: '1.1.1.1', sid: 's1', rate, jtiTtlSeconds: 150 })).toEqual({
      status: 'ok',
      score: 42,
      engineAlive: true,
    });
  });

  it('reports ip and session blocks', async () => {
    await redis.set(`${prefix}block:ip:9.9.9.9`, '1');
    await redis.set(`${prefix}block:sid:bad`, '1');
    expect((await store.checkAndRecord({ ip: '9.9.9.9', sid: 's', rate, jtiTtlSeconds: 150 })).status).toBe('blocked_ip');
    expect((await store.checkAndRecord({ ip: '1.1.1.1', sid: 'bad', rate, jtiTtlSeconds: 150 })).status).toBe('blocked_sid');
  });

  it('rejects a reused jti and stores it with the configured ttl', async () => {
    const jti = { jkt: 'K', id: 'abc' };
    const input = { ip: 'i', sid: 's', jti, rate, jtiTtlSeconds: 150 };
    expect((await store.checkAndRecord(input)).status).toBe('ok');
    expect(await redis.ttl(`${prefix}jti:K:abc`)).toBeGreaterThan(140);
    expect((await store.checkAndRecord(input)).status).toBe('replay');
  });

  it('lets a jti be used again once its ttl expires', async () => {
    const input = { ip: 'i', sid: 's', jti: { jkt: 'K', id: 'short' }, rate, jtiTtlSeconds: 1 };
    expect((await store.checkAndRecord(input)).status).toBe('ok');
    await sleep(1100);
    expect((await store.checkAndRecord(input)).status).toBe('ok');
  });

  it('creates no jti key when anti-replay is off', async () => {
    await store.checkAndRecord({ ip: 'i', sid: 's', rate, jtiTtlSeconds: 150 });
    expect((await keys()).filter((k) => k.includes(':jti:'))).toEqual([]);
  });

  it('a replay does not consume quota', async () => {
    const small = { limit: 2, windowSeconds: 60 };
    const base = { ip: 'i', sid: 's', rate: small, jtiTtlSeconds: 150 };
    expect((await store.checkAndRecord({ ...base, jti: { jkt: 'K', id: 'a' } })).status).toBe('ok');
    for (let i = 0; i < 5; i++) {
      expect((await store.checkAndRecord({ ...base, jti: { jkt: 'K', id: 'a' } })).status).toBe('replay');
    }
    expect((await store.checkAndRecord({ ...base, jti: { jkt: 'K', id: 'b' } })).status).toBe('ok');
    expect((await store.checkAndRecord({ ...base, jti: { jkt: 'K', id: 'c' } })).status).toBe('rate');
  });

  it('a concurrent burst passes exactly `limit` requests', async () => {
    const small = { limit: 50, windowSeconds: 60 };
    const results = await Promise.all(
      ids(200).map((id) => store.checkAndRecord({ ip: 'i', sid: 'burst', jti: { jkt: 'K', id }, rate: small, jtiTtlSeconds: 150 })),
    );
    expect(results.filter((r) => r.status === 'ok')).toHaveLength(50);
    expect(results.filter((r) => r.status === 'rate')).toHaveLength(150);
  });

  it('concurrent uses of the same jti succeed exactly once', async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () => store.checkAndRecord({ ip: 'i', sid: 's', jti: { jkt: 'K', id: 'same' }, rate, jtiTtlSeconds: 150 })),
    );
    expect(results.filter((r) => r.status === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'replay')).toHaveLength(29);
  });

  it('the rate window expires and always carries a ttl', async () => {
    const tiny = { limit: 1, windowSeconds: 1 };
    const input = { ip: 'i', sid: 'w', rate: tiny, jtiTtlSeconds: 150 };
    expect((await store.checkAndRecord(input)).status).toBe('ok');
    expect(await redis.ttl(`${prefix}rate:sid:w`)).toBeGreaterThan(0);
    expect((await store.checkAndRecord(input)).status).toBe('rate');
    await sleep(1100);
    expect((await store.checkAndRecord(input)).status).toBe('ok');
  });

  it('repairs a rate key that lost its ttl', async () => {
    await redis.set(`${prefix}rate:sid:stuck`, '5');
    await store.checkAndRecord({ ip: 'i', sid: 'stuck', rate, jtiTtlSeconds: 150 });
    expect(await redis.ttl(`${prefix}rate:sid:stuck`)).toBeGreaterThan(0);
  });

  it('falls back to the ip for the quota when there is no session', async () => {
    await store.checkAndRecord({ ip: '5.5.5.5', rate, jtiTtlSeconds: 150 });
    expect(await redis.get(`${prefix}rate:ip:5.5.5.5`)).toBe('1');
  });

  it('keeps every key under the configured prefix', async () => {
    const id = randomUUID();
    const sid = `sid-${id}`;
    await store.checkAndRecord({ ip: 'i', sid, jti: { jkt: 'K', id }, rate, jtiTtlSeconds: 150 });
    // Other suites share this Redis, so look only at the keys this call must have created.
    expect(await redis.keys(`*${id}*`)).toEqual(expect.arrayContaining([`${prefix}jti:K:${id}`, `${prefix}rate:sid:${sid}`]));
    expect((await redis.keys(`*${id}*`)).every((k) => k.startsWith(prefix))).toBe(true);
  });

  it('waitUntilReady resolves true when Redis answers and false (without throwing) when it does not', async () => {
    const fresh = createRedisClient(URL);
    expect(await waitUntilReady(fresh)).toBe(true);
    fresh.disconnect();
    const dead = createRedisClient('redis://127.0.0.1:1');
    expect(await waitUntilReady(dead, 300)).toBe(false);
    dead.disconnect();
  });

  it('raises StateUnavailableError when Redis is down', async () => {
    const dead = createRedisClient('redis://127.0.0.1:1', { commandTimeout: 200 });
    const broken = new RedisStateStore(dead, prefix);
    await expect(broken.checkAndRecord({ ip: 'i', sid: 's', rate, jtiTtlSeconds: 150 })).rejects.toBeInstanceOf(
      StateUnavailableError,
    );
    dead.disconnect();
  });
});
