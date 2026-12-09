import { describe, expect, it } from 'vitest';
import { analyze, type Counters } from './analyze.js';
import { bucketKeys, parseCounters } from './format.js';

/** Builds the counters of one route the way the SDK writes them. */
function route(kind: string, name: string, c: { req: number; dpop?: number; bearer?: number; none?: number; would?: Record<string, number>; rej?: Record<string, number> }): Counters {
  const out: Counters = { [`req|${kind}|${name}`]: c.req };
  if (c.dpop) out[`scheme|${kind}|${name}|dpop`] = c.dpop;
  if (c.bearer) out[`scheme|${kind}|${name}|bearer`] = c.bearer;
  if (c.none) out[`scheme|${kind}|${name}|none`] = c.none;
  for (const [reason, n] of Object.entries(c.would ?? {})) out[`would|${kind}|${name}|${reason}`] = n;
  for (const [reason, n] of Object.entries(c.rej ?? {})) out[`rej|${kind}|${name}|${reason}`] = n;
  return out;
}
const merge = (...parts: Counters[]): Counters => Object.assign({}, ...parts);
const withMode = (mode: string, total: number): Counters => ({ [`mode|${mode}`]: total });

describe('parseCounters', () => {
  it('reads what the SDK writes, ignores unknown fields and non-numbers', () => {
    const report = parseCounters({ ...route('low-risk', 'GET /a', { req: 10, dpop: 10 }), 'future|x': 5, 'req|low-risk|GET /b': 'oops' as never });
    expect(report.routes.map((r) => r.route)).toEqual(['GET /a']);
    expect(report.routes[0]).toMatchObject({ kind: 'low-risk', requests: 10, schemes: { dpop: 10 } });
  });

  it('keeps the field order independent of how Redis returned it', () => {
    const a = parseCounters({ 'scheme|low-risk|GET /a|dpop': 3, 'req|low-risk|GET /a': 3 });
    expect(a.routes[0]!.requests).toBe(3);
  });
});

describe('bucketKeys', () => {
  it('lists the hourly buckets of the window, newest first, with the prefix', () => {
    const keys = bucketKeys('app:', new Date('2026-12-09T14:30:00Z'), 3);
    expect(keys).toEqual(['app:readiness:2026120914', 'app:readiness:2026120913', 'app:readiness:2026120912']);
  });
});

describe('verdict: not enough traffic', () => {
  it('says unknown for both steps, with the count it saw', () => {
    const r = analyze(parseCounters(merge(route('low-risk', 'GET /a', { req: 40, dpop: 40 }), withMode('observe', 40))), { hours: 24 });
    expect(r.rateLimit.status).toBe('unknown');
    expect(r.full.status).toBe('unknown');
    expect(r.rateLimit.summary).toMatch(/40 requests/);
  });

  it('says so when nothing was recorded at all', () => {
    const r = analyze(parseCounters({}), { hours: 24 });
    expect(r.totalRequests).toBe(0);
    expect(r.rateLimit.status).toBe('unknown');
    expect(r.currentMode).toBeUndefined();
  });
});

describe('verdict: rate-limit', () => {
  const base = merge(withMode('observe', 1000));

  it('ready when almost nothing would be limited or blocked', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 1000, dpop: 1000, would: { rate_limited: 3 } }))), { hours: 24 });
    expect(r.rateLimit.status).toBe('ready');
    expect(r.rateLimit.blockers).toEqual([]);
  });

  it('not yet when a route would have 1% or more of its requests limited, and names the route and the reason', () => {
    const r = analyze(
      parseCounters(merge(base, route('low-risk', 'GET /a', { req: 900, dpop: 900 }), route('sensitive', 'POST /transfers', { req: 100, dpop: 100, would: { rate_limited: 12, blocked: 3 } }))),
      { hours: 24 },
    );
    expect(r.rateLimit.status).toBe('not-yet');
    expect(r.rateLimit.blockers).toEqual([expect.objectContaining({ route: 'POST /transfers', count: 15, share: 0.15, reason: 'rate_limited, blocked' })]);
  });

  it('ignores routes with too few requests to mean anything', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 990, dpop: 990 }), route('low-risk', 'GET /rare', { req: 10, dpop: 10, would: { rate_limited: 5 } }))), { hours: 24 });
    expect(r.rateLimit.status).toBe('ready');
  });

  it('is already enforced when the guard runs in rate-limit or full', () => {
    for (const mode of ['rate-limit', 'full']) {
      const r = analyze(parseCounters(merge(withMode(mode, 1000), route('low-risk', 'GET /a', { req: 1000, dpop: 1000 }))), { hours: 24 });
      expect(r.rateLimit.status).toBe('ready');
      expect(r.rateLimit.summary).toMatch(/already/i);
    }
  });
});

describe('verdict: full', () => {
  const base = merge(withMode('rate-limit', 1000));

  it('ready when the non-public routes are all DPoP', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 700, dpop: 700 }), route('sensitive', 'POST /t', { req: 200, dpop: 200 }), route('public', 'POST /login', { req: 100, none: 100 }))), { hours: 24 });
    expect(r.full.status).toBe('ready');
  });

  it('public routes never count against it, even without credentials', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 500, dpop: 500 }), route('public', 'GET /health', { req: 500, none: 500 }))), { hours: 24 });
    expect(r.full.status).toBe('ready');
  });

  it('not yet when clients still send Bearer or nothing on a protected route, with the share', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 600, dpop: 400, bearer: 150, none: 50 }), route('public', 'GET /health', { req: 400, none: 400 }))), { hours: 24 });
    expect(r.full.status).toBe('not-yet');
    expect(r.full.blockers).toEqual([expect.objectContaining({ route: 'GET /a', count: 200, reason: 'not DPoP' })]);
    expect(r.full.blockers[0]!.share).toBeCloseTo(1 / 3);
  });

  it('counts a low trust score on a sensitive route as a blocker', () => {
    const r = analyze(parseCounters(merge(base, route('sensitive', 'POST /t', { req: 1000, dpop: 1000, would: { low_score: 50 } }))), { hours: 24 });
    expect(r.full.status).toBe('not-yet');
    expect(r.full.blockers).toEqual([expect.objectContaining({ route: 'POST /t', reason: 'low_score' })]);
  });

  it('unknown when there is no protected traffic to judge', () => {
    const r = analyze(parseCounters(merge(base, route('public', 'GET /health', { req: 1000, none: 1000 }))), { hours: 24 });
    expect(r.full.status).toBe('unknown');
  });

  it('already in full: ready, nothing to estimate', () => {
    const r = analyze(parseCounters(merge(withMode('full', 1000), route('low-risk', 'GET /a', { req: 1000, dpop: 1000 }))), { hours: 24 });
    expect(r.full.status).toBe('ready');
    expect(r.full.summary).toMatch(/already/i);
  });

  it('is an estimate: it says it does not verify signatures', () => {
    const r = analyze(parseCounters(merge(base, route('low-risk', 'GET /a', { req: 1000, dpop: 1000 }))), { hours: 24 });
    expect(r.full.caveat).toMatch(/not verif/i);
  });
});

describe('current mode', () => {
  it('is the mode that served the most requests in the window', () => {
    const r = analyze(parseCounters(merge(withMode('observe', 100), withMode('rate-limit', 900), route('low-risk', 'GET /a', { req: 1000, dpop: 1000 }))), { hours: 24 });
    expect(r.currentMode).toBe('rate-limit');
  });
});
