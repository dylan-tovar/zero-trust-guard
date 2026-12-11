import { describe, expect, it } from 'vitest';
import { ATTACKER_EMAIL, type DemoData } from '../adapters/seed-users.js';
import type { AbuseRun } from './abuse.js';
import { distributedVariants, renderDistributed, sessionPlans } from './distributed.js';

const data: DemoData = {
  users: ['a@demo.test', 'b@demo.test', 'c@demo.test', 'd@demo.test', 'e@demo.test', 'f@demo.test'],
  ordersByEmail: new Map([
    [ATTACKER_EMAIL, [2]],
    ['a@demo.test', [5]],
    ['b@demo.test', [6]],
  ]),
};

const run: AbuseRun = {
  detected: false,
  blocked: false,
  timeToBlockMs: null,
  requests: 6,
  anomalous: 6,
  failed: 0,
  rules: [],
  stagesMs: { event: null, evaluation: null, incident: null },
};

describe('distributedVariants', () => {
  it('splits the same enumeration over more sessions, with one account and with one each', () => {
    expect(distributedVariants().map((v) => `${v.sessions} ${v.accounts}`)).toEqual([
      '1 one', '2 one', '3 one', '4 one', '6 one', '2 separate', '3 separate', '4 separate', '6 separate',
    ]);
  });
});

describe('sessionPlans', () => {
  it('gives each session its own share of the orders, never one the attacker owns', () => {
    const plans = sessionPlans({ sessions: 4, accounts: 'one' }, data);
    expect(plans.map((p) => p.targets.length)).toEqual([6, 6, 6, 6]);
    const all = plans.flatMap((p) => p.targets);
    expect(new Set(all).size).toBe(24);
    expect(all).not.toContain(2);
    expect(new Set(plans.map((p) => p.email))).toEqual(new Set([ATTACKER_EMAIL]));
  });

  it('uses a different account per session when asked, skipping the orders of all of them', () => {
    const plans = sessionPlans({ sessions: 3, accounts: 'separate' }, data);
    expect(plans.map((p) => p.email)).toEqual([ATTACKER_EMAIL, 'a@demo.test', 'b@demo.test']);
    const all = plans.flatMap((p) => p.targets);
    expect(all).toHaveLength(24);
    for (const owned of [2, 5, 6]) expect(all).not.toContain(owned);
  });
});

describe('renderDistributed', () => {
  const results = distributedVariants().map((variant) => ({
    variant,
    runs: Array.from({ length: variant.sessions }, () => (variant.sessions === 1 ? { ...run, blocked: true, detected: true, anomalous: 9 } : run)),
  }));
  const markdown = renderDistributed(results, { seed: 7, generatedAt: '2026-12-11T00:00:00.000Z' });

  it('shows how many orders were probed and how many sessions were blocked', () => {
    expect(markdown).toContain('| 1 | 24 | 9 of 24, 1 of 1 blocked | same as one account |');
    expect(markdown).toContain('| 4 | 6 | 24 of 24, 0 of 4 blocked | 24 of 24, 0 of 4 blocked |');
  });

  it('records the seed', () => {
    expect(markdown).toContain('Seed 7');
  });
});
