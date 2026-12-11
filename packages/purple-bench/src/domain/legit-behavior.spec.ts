import { describe, expect, it } from 'vitest';
import { actionsFor, isExposure, isHarm, mergeLegit, PROFILES, profileFor, SPECIAL_STEP } from './legit-behavior.js';

const context = { foreign: [7, 9], pick: (min: number) => min };

describe('profileFor', () => {
  it('gives six of every ten users normal behaviour and one each of the rest', () => {
    const profiles = Array.from({ length: 30 }, (_, i) => profileFor(i, true));
    const count = (p: string) => profiles.filter((x) => x === p).length;
    expect(PROFILES.map(count)).toEqual([18, 3, 3, 3, 3]);
  });

  it('makes everyone normal when profiles are off', () => {
    expect(Array.from({ length: 10 }, (_, i) => profileFor(i, false))).toEqual(Array(10).fill('normal'));
  });
});

describe('actionsFor', () => {
  it('leaves a normal step as one request that must succeed', () => {
    expect(actionsFor('normal', SPECIAL_STEP, '/products', context)).toEqual({ requests: [{ path: '/products' }], together: false });
  });

  it('sends the same request twice on a double click', () => {
    expect(actionsFor('double-click', SPECIAL_STEP, '/orders/1', context)).toEqual({
      requests: [{ path: '/orders/1' }, { path: '/orders/1' }],
      together: true,
    });
  });

  it('reloads in a burst of at least five requests, once', () => {
    const burst = actionsFor('reload', SPECIAL_STEP, '/products', context);
    expect(burst.requests).toHaveLength(5);
    expect(burst.together).toBe(true);
    expect(actionsFor('reload', SPECIAL_STEP + 1, '/products', context).requests).toHaveLength(1);
  });

  it("opens another user's order and expects a 404", () => {
    expect(actionsFor('foreign-link', SPECIAL_STEP, '/products', context).requests).toEqual([{ path: '/orders/7', expected: 404 }]);
  });

  it('retries a refused request twice, one after another', () => {
    const retry = actionsFor('retry', SPECIAL_STEP, '/products', context);
    expect(retry.requests).toEqual(Array(3).fill({ path: '/orders/7', expected: 404 }));
    expect(retry.together).toBe(false);
  });
});

describe('isHarm', () => {
  it('does not count success or the refusal the user asked for', () => {
    expect(isHarm(200)).toBe(false);
    expect(isHarm(404, 404)).toBe(false);
  });

  it('counts a refusal of a request that should succeed', () => {
    expect(isHarm(404)).toBe(true);
    expect(isHarm(429)).toBe(true);
  });

  it('counts any other refusal of a request that expected a 404', () => {
    expect(isHarm(403, 404)).toBe(true);
  });
});

describe('isExposure', () => {
  it("flags another user's order that was served", () => {
    expect(isExposure(200, 404)).toBe(true);
  });

  it('does not flag a refusal, or the success of an ordinary request', () => {
    expect(isExposure(404, 404)).toBe(false);
    expect(isExposure(200)).toBe(false);
  });
});

describe('mergeLegit', () => {
  it('adds up users, requests, refusals and profiles across groups', () => {
    const group = { users: 2, affected: 1, exposed: 1, requests: 10, refusals: { '429 rate_limited': 1 }, profiles: { retry: { users: 2, affected: 1 } } };
    expect(mergeLegit([group, group])).toEqual({
      users: 4,
      affected: 2,
      exposed: 2,
      requests: 20,
      refusals: { '429 rate_limited': 2 },
      profiles: { retry: { users: 4, affected: 2 } },
    });
  });
});
