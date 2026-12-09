import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { RedisRuleSignals } from '../src/adapters/redis/rule-signals.js';
import { ScoreStore } from '../src/adapters/redis/score-store.js';
import { DEFAULT_POLICY, type Policy } from '../src/domain/policy.js';
import { Keys } from '../src/redis/keys.js';

const policy: Policy = { ...DEFAULT_POLICY, version: 1, author: 'test', reason: null, createdAt: new Date(0) };
const T0 = 1_800_000_000_000;

describe('Redis signals and score store (integration)', () => {
  let redis: Redis;
  let keys: Keys;
  let store: ScoreStore;
  let signals: RedisRuleSignals;
  const prefix = `engine-test-${randomUUID()}:`;
  beforeAll(() => {
    redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
    keys = new Keys(prefix);
    store = new ScoreStore(redis, keys);
    signals = new RedisRuleSignals(redis, keys);
  });
  afterAll(async () => {
    const all = await redis.keys(`${prefix}*`);
    if (all.length > 0) await redis.del(...all);
    redis.disconnect();
  });

  describe('score store', () => {
    it('subtracts points and publishes the score where the SDK reads it, with a TTL', async () => {
      expect(await store.penalize('a1', 50, policy, T0)).toEqual({ outcome: 'penalized', score: 50 });
      expect(await redis.get(`${prefix}score:sid:a1`)).toBe('50');
      expect(await redis.ttl(`${prefix}score:sid:a1`)).toBeGreaterThan(0);
      expect(await redis.exists(`${prefix}block:sid:a1`)).toBe(0);
    });

    it('never goes below zero', async () => {
      expect(await store.penalize('a2', 150, policy, T0)).toEqual({ outcome: 'blocked', score: 0 });
    });

    it('blocks and revokes when the score falls below the threshold, and not at the threshold', async () => {
      expect((await store.penalize('a3', 80, policy, T0)).outcome).toBe('penalized'); // 20 is not below 20
      expect(await store.penalize('a3', 1, policy, T0)).toEqual({ outcome: 'blocked', score: 19 });
      expect(await redis.exists(`${prefix}block:sid:a3`)).toBe(1);
      expect(await redis.ttl(`${prefix}block:sid:a3`)).toBeGreaterThan(policy.thresholds.revocationBlockSeconds - 5);
      expect(await store.isRevoked('a3')).toBe(true);
    });

    it('ignores a revoked session: no more points, no second block', async () => {
      await store.penalize('a4', 90, policy, T0);
      expect((await store.penalize('a4', 5, policy, T0)).outcome).toBe('ignored');
    });

    it('applies concurrent penalties without losing any', async () => {
      await Promise.all(Array.from({ length: 8 }, () => store.penalize('a5', 5, policy, T0)));
      expect(await redis.get(`${prefix}score:sid:a5`)).toBe('60');
    });

    it('keeps a revocation block alive when activity touches the session', async () => {
      await store.penalize('a6', 95, policy, T0);
      await store.touch('a6', 60);
      expect(await redis.ttl(`${prefix}block:sid:a6`)).toBeGreaterThan(60);
      expect(await redis.ttl(`${prefix}engine:sess:a6`)).toBeGreaterThan(60);
    });

    describe('recovery', () => {
      const minute = policy.thresholds.recoveryIntervalSeconds * 1000;

      it('gives points back only after a quiet interval, gradually, up to 100', async () => {
        await store.penalize('r1', 30, policy, T0); // 70
        await store.recoverDue(policy, T0 + minute - 1); // not due yet
        expect(await redis.get(`${prefix}score:sid:r1`)).toBe('70');
        await store.recoverDue(policy, T0 + minute);
        expect(await redis.get(`${prefix}score:sid:r1`)).toBe('75');
        // A second pass right away gives nothing more: the next point is a full interval away.
        await store.recoverDue(policy, T0 + minute + 1);
        expect(await redis.get(`${prefix}score:sid:r1`)).toBe('75');
        for (let i = 2; i <= 6; i += 1) await store.recoverDue(policy, T0 + minute * i);
        expect(await redis.exists(`${prefix}score:sid:r1`)).toBe(0); // back to 100: no key, the SDK reads "no penalty"
        expect(await redis.exists(`${prefix}engine:sess:r1`)).toBe(0);
      });

      it('restarts the wait when a new signal arrives', async () => {
        await store.penalize('r2', 30, policy, T0);
        await store.penalize('r2', 10, policy, T0 + minute - 1000); // 60, last signal just before the first would be due
        await store.recoverDue(policy, T0 + minute);
        expect(await redis.get(`${prefix}score:sid:r2`)).toBe('60');
        await store.recoverDue(policy, T0 + minute - 1000 + minute);
        expect(await redis.get(`${prefix}score:sid:r2`)).toBe('65');
      });

      it('never recovers a revoked session', async () => {
        await store.penalize('r3', 95, policy, T0);
        await store.recoverDue(policy, T0 + minute * 100);
        expect(await redis.get(`${prefix}score:sid:r3`)).toBe('5');
        expect(await store.isRevoked('r3')).toBe(true);
        expect(await redis.exists(`${prefix}block:sid:r3`)).toBe(1);
      });
    });

    describe('ip blocks', () => {
      it('blocks an IP only after enough different sessions were blocked from it', async () => {
        expect(await store.registerBlockedSession('203.0.113.7', 'x1', policy, T0)).toBe(false);
        expect(await store.registerBlockedSession('203.0.113.7', 'x1', policy, T0 + 1)).toBe(false); // same session twice counts once
        expect(await store.registerBlockedSession('203.0.113.7', 'x2', policy, T0 + 2)).toBe(false);
        expect(await redis.exists(`${prefix}block:ip:203.0.113.7`)).toBe(0);
        expect(await store.registerBlockedSession('203.0.113.7', 'x3', policy, T0 + 3)).toBe(true);
        expect(await redis.ttl(`${prefix}block:ip:203.0.113.7`)).toBeGreaterThan(0);
        // Already blocked: not reported as new.
        expect(await store.registerBlockedSession('203.0.113.7', 'x4', policy, T0 + 4)).toBe(false);
      });

      it('forgets blocked sessions older than the window', async () => {
        const hour = policy.thresholds.ipBlockWindowSeconds * 1000;
        await store.registerBlockedSession('198.51.100.1', 'y1', policy, T0);
        await store.registerBlockedSession('198.51.100.1', 'y2', policy, T0 + 1);
        expect(await store.registerBlockedSession('198.51.100.1', 'y3', policy, T0 + hour + 10)).toBe(false);
      });
    });
  });

  describe('rule signals', () => {
    it('counts in a window that expires', async () => {
      expect(await signals.count('replay', 'c1', 60)).toBe(1);
      expect(await signals.count('replay', 'c1', 60)).toBe(2);
      const key = keys.counter('replay', 'c1');
      expect(await redis.ttl(key)).toBeGreaterThan(0);
      await redis.pexpire(key, 1);
      await new Promise((r) => setTimeout(r, 10));
      expect(await signals.count('replay', 'c1', 60)).toBe(1);
    });

    it('counts distinct resources only once and bounds the set', async () => {
      for (const p of ['/a', '/b', '/a', '/c']) await signals.distinct('enumeration', 'd1', p, 60);
      expect(await signals.distinct('enumeration', 'd1', '/d', 60)).toBe(4);
      for (let i = 0; i < 1100; i += 1) await signals.distinct('enumeration', 'd2', `/p${i}`, 60);
      expect(await redis.zcard(keys.distinct('enumeration', 'd2'))).toBe(1000);
    });

    it('tracks a run of errors and ends it on success', async () => {
      expect(await signals.streak('s1', true, 60)).toBe(1);
      expect(await signals.streak('s1', true, 60)).toBe(2);
      expect(await signals.streak('s1', false, 60)).toBe(0);
      expect(await signals.streak('s1', true, 60)).toBe(1);
    });

    it('detects a network change after a baseline, ignoring fields the event lacks', async () => {
      expect(await signals.networkChanged('n1', '203.0.113.7', 'curl', 60)).toBe(false);
      expect(await signals.networkChanged('n1', '203.0.113.7', 'curl', 60)).toBe(false);
      expect(await signals.networkChanged('n1', undefined, 'curl', 60)).toBe(false);
      expect(await signals.networkChanged('n1', '198.51.100.9', 'curl', 60)).toBe(true);
      expect(await signals.networkChanged('n1', '198.51.100.9', 'Mozilla', 60)).toBe(true);
      expect(await signals.networkChanged('n1', '198.51.100.9', 'Mozilla', 60)).toBe(false);
    });

    it('lets a rule claim its cooldown once per window', async () => {
      expect(await signals.claim('replay', 'k1', 60)).toBe(true);
      expect(await signals.claim('replay', 'k1', 60)).toBe(false);
      expect(await signals.claim('enumeration', 'k1', 60)).toBe(true);
    });
  });
});
