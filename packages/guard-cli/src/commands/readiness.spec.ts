import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ReadinessEventSink, type ReadinessRedis } from '../../../guard-sdk/src/adapters/readiness-event.sink';
import type { GuardEventRecord } from '../../../guard-sdk/src/ports/event-sink';
import type { Counters } from '../readiness/format.js';
import { runReadiness, type ReadinessDeps, type ReadinessOptions } from './readiness.js';

const NOW = new Date('2026-12-09T14:30:00Z');

function harness(counters: Counters | Error, over: Partial<ReadinessOptions> = {}) {
  const out: string[] = [];
  const asked: string[][] = [];
  const deps: ReadinessDeps = {
    log: (line) => out.push(line),
    error: (line) => out.push(line),
    now: () => NOW,
    readCounters: async (keys) => {
      asked.push(keys);
      if (counters instanceof Error) throw counters;
      return counters;
    },
  };
  const options: ReadinessOptions = { redisUrl: 'redis://localhost:6379', prefix: 'app:', hours: 24, json: false, ...over };
  return { deps, options, asked, text: () => stripVTControlCharacters(out.join('\n')), raw: () => out.join('\n') };
}

const traffic = (dpop: number, bearer = 0): Counters => ({
  'mode|observe': dpop + bearer,
  'req|low-risk|GET /orders': dpop + bearer,
  'scheme|low-risk|GET /orders|dpop': dpop,
  ...(bearer > 0 && { 'scheme|low-risk|GET /orders|bearer': bearer }),
});

describe('readiness command', () => {
  it('reads the buckets of the window with the prefix and prints a verdict per step', async () => {
    const h = harness(traffic(1000));
    expect(await runReadiness(h.options, h.deps)).toBe(0);
    expect(h.asked[0]).toHaveLength(24);
    expect(h.asked[0]![0]).toBe('app:readiness:2026120914');
    expect(h.text()).toMatch(/1,?000 requests/);
    expect(h.text()).toMatch(/observe/);
    expect(h.text()).toMatch(/READY\s+rate-limit/);
    expect(h.text()).toMatch(/READY\s+full/);
  });

  it('names the routes that block a step, with their share', async () => {
    const h = harness(traffic(700, 300));
    await runReadiness(h.options, h.deps);
    expect(h.text()).toMatch(/NOT YET\s+full/);
    expect(h.text()).toMatch(/GET \/orders\s+[█░]{10}\s+30%.*not DPoP/);
  });

  it('with no data, explains where to look instead of printing verdicts', async () => {
    const h = harness({});
    expect(await runReadiness(h.options, h.deps)).toBe(0);
    expect(h.text()).toMatch(/No readiness data/);
    expect(h.text()).toMatch(/app:/);
    expect(h.text()).not.toMatch(/READY/);
  });

  it('--json prints one parseable document and nothing else', async () => {
    const h = harness(traffic(1000));
    await runReadiness({ ...h.options, json: true }, h.deps);
    const parsed = JSON.parse(h.raw());
    expect(parsed).toMatchObject({ hours: 24, totalRequests: 1000, currentMode: 'observe', rateLimit: { status: 'ready' }, full: { status: 'ready' } });
  });

  it('a Redis failure exits 1 with a message that does not include the password in the URL', async () => {
    const h = harness(new Error('connect ECONNREFUSED'), { redisUrl: 'redis://:s3cret@db.internal:6379' });
    expect(await runReadiness(h.options, h.deps)).toBe(1);
    expect(h.text()).toMatch(/Could not read Redis/);
    expect(h.text()).not.toContain('s3cret');
  });

  it.each([0, -3, 1.5, 24 * 31])('rejects --hours %s', async (hours) => {
    const h = harness({});
    expect(await runReadiness({ ...h.options, hours }, h.deps)).toBe(1);
    expect(h.asked).toEqual([]);
  });
});

describe('contract with the SDK writer', () => {
  /** A Redis that stores what the SDK's sink writes, and hands it back the way HGETALL does. */
  function memoryRedis() {
    const hashes = new Map<string, Record<string, string>>();
    const redis: ReadinessRedis = {
      pipeline() {
        const ops: Array<() => void> = [];
        const p = {
          hincrby(key: string, field: string, by: number) {
            ops.push(() => {
              const hash = hashes.get(key) ?? {};
              hash[field] = String(Number(hash[field] ?? 0) + by);
              hashes.set(key, hash);
            });
            return p;
          },
          expire: () => p,
          async exec() {
            ops.forEach((op) => op());
            return [];
          },
        };
        return p;
      },
    };
    return { redis, hashes };
  }

  const event = (over: Partial<GuardEventRecord>): GuardEventRecord => ({
    ts: '2026-12-09T14:05:00Z', mode: 'observe', method: 'GET', path: '/orders/42', decision: 'allow',
    would_reject: false, degraded: false, route_kind: 'low-risk', auth_scheme: 'dpop', ...over,
  });

  it('what the SDK sink writes is what the command reads and judges', async () => {
    const { redis, hashes } = memoryRedis();
    const sink = new ReadinessEventSink(redis, { keyPrefix: 'app:', clock: { now: () => NOW } });
    for (let i = 0; i < 80; i++) sink.emit(event({ path: `/orders/${i}` }));
    for (let i = 0; i < 40; i++) sink.emit(event({ auth_scheme: 'bearer', would_reject: true, would_reject_reason: 'rate_limited' }));
    await sink.flush();

    const h = harness({});
    const deps: ReadinessDeps = {
      ...h.deps,
      readCounters: async (keys) => {
        const merged: Record<string, number> = {};
        for (const key of keys) for (const [field, value] of Object.entries(hashes.get(key) ?? {})) merged[field] = (merged[field] ?? 0) + Number(value);
        return merged;
      },
    };
    await runReadiness({ ...h.options, json: true }, deps);
    const report = JSON.parse(h.raw());
    expect(report.totalRequests).toBe(120);
    expect(report.routes).toHaveLength(1); // /orders/0../orders/79 collapsed to one route
    expect(report.rateLimit.status).toBe('not-yet');
    expect(report.rateLimit.blockers[0]).toMatchObject({ route: 'GET /orders/:id', count: 40, reason: 'rate_limited' });
    expect(report.full.status).toBe('not-yet');
    expect(report.full.blockers[0]).toMatchObject({ route: 'GET /orders/:id', count: 40, reason: 'not DPoP' });
  });
});
