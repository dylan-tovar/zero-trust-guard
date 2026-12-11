import { describe, expect, it } from 'vitest';
import type { AbuseRun } from './abuse.js';
import { renderSweep, sweepVariants } from './sweep.js';

const run: AbuseRun = {
  detected: false,
  blocked: false,
  timeToBlockMs: null,
  requests: 24,
  anomalous: 24,
  failed: 0,
  rules: [],
  stagesMs: { event: null, evaluation: null, incident: null },
};

describe('sweepVariants', () => {
  const variants = sweepVariants();

  it('crosses every pace with every share of valid reads, then varies the volume', () => {
    expect(variants.filter((v) => v.axis === 'pace')).toHaveLength(15);
    expect(variants.filter((v) => v.axis === 'volume').map((v) => v.spec.requests)).toEqual([6, 8, 10, 12, 16]);
  });

  it('gives every variant its own id, so each gets its own random sequence', () => {
    expect(new Set(variants.map((v) => v.spec.id)).size).toBe(variants.length);
  });
});

describe('renderSweep', () => {
  const results = sweepVariants().map((variant) => ({
    variant,
    run:
      variant.spec.intervalMs === 10_000
        ? run
        : variant.spec.intervalMs === 7_000
          ? { ...run, detected: true }
          : { ...run, detected: true, blocked: true, requests: 9 },
  }));
  const markdown = renderSweep(results, { seed: 7, generatedAt: '2026-12-10T00:00:00.000Z' });

  it('shows each pace as a row, from blocked to escaped', () => {
    expect(markdown).toContain('| 0.25 s | blocked at 9 | blocked at 9 | blocked at 9 |');
    expect(markdown).toContain('| 7 s | detected only | detected only | detected only |');
    expect(markdown).toContain('| 10 s | escaped | escaped | escaped |');
  });

  it('shows each volume as a row', () => {
    expect(markdown).toContain('| 6 | blocked at 9 |');
  });

  it('counts the variants that were never blocked, and records the seed', () => {
    expect(markdown).toContain('6 of 20 variants were never blocked.');
    expect(markdown).toContain('Seed 7');
  });
});
