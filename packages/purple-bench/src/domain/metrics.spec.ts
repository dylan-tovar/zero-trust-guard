import { describe, expect, it } from 'vitest';
import { buildMetrics, percentile, type MetricInput } from './metrics.js';

describe('percentile', () => {
  it('uses the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([], 95)).toBeUndefined();
  });
});

const input: MetricInput = {
  rejections: { attempts: 40, rejected: 40 },
  detection: { runs: 20, detected: 18 },
  falsePositives: { users: 30, affected: 0 },
  latency: { withSdkP95Ms: 12, withoutSdkP95Ms: 4 },
  timesToBlockMs: [800, 1200],
};

const byId = (i: MetricInput) => Object.fromEntries(buildMetrics(i).map((m) => [m.id, m]));

describe('buildMetrics', () => {
  it('reports the five metrics with their values and whether the goal was met', () => {
    expect(buildMetrics(input).map((m) => [m.id, m.value, m.status])).toEqual([
      ['rejection', 100, 'met'],
      ['detection', 90, 'met'],
      ['falsePositives', 0, 'met'],
      ['latency', 8, 'met'],
      ['timeToBlock', 1200, 'met'],
    ]);
  });

  it('fails a goal that is not reached', () => {
    const missed = byId({
      rejections: { attempts: 40, rejected: 39 },
      detection: { runs: 20, detected: 17 },
      falsePositives: { users: 30, affected: 1 },
      latency: { withSdkP95Ms: 19, withoutSdkP95Ms: 4 },
      timesToBlockMs: [2000],
    });
    expect(Object.values(missed).map((m) => m.status)).toEqual(['missed', 'missed', 'missed', 'missed', 'missed']);
  });

  it('counts a run that never blocked against the time to block', () => {
    const half = byId({ ...input, timesToBlockMs: [800, null] }).timeToBlock!;
    expect([half.value, half.status, half.sample]).toEqual([null, 'missed', '1/2 runs blocked']);
    const rare = byId({ ...input, timesToBlockMs: [...Array<number>(39).fill(900), null] }).timeToBlock!;
    expect([rare.value, rare.status, rare.sample]).toEqual([900, 'met', '39/40 runs blocked']);
  });

  it('never calls an unmeasured metric met', () => {
    const empty = byId({
      rejections: { attempts: 0, rejected: 0 },
      detection: { runs: 0, detected: 0 },
      falsePositives: { users: 0, affected: 0 },
      latency: undefined,
      timesToBlockMs: [],
    });
    expect(Object.values(empty).map((m) => [m.value, m.status])).toEqual(Array(5).fill([null, 'not measured']));
  });
});
