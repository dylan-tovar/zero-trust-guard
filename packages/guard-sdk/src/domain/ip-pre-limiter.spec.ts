import { describe, expect, it } from 'vitest';
import { IpPreLimiter } from './ip-pre-limiter';

function make(limit = 3, windowSeconds = 10, maxEntries = 100) {
  let t = 0;
  const clock = { now: () => new Date(t) };
  return { limiter: new IpPreLimiter({ limit, windowSeconds, maxEntries }, clock), advance: (s: number) => (t += s * 1000) };
}

describe('IpPreLimiter', () => {
  it('allows up to the limit per ip and then blocks', () => {
    const { limiter } = make();
    expect([1, 2, 3, 4].map(() => limiter.allow('1.1.1.1'))).toEqual([true, true, true, false]);
    expect(limiter.allow('2.2.2.2')).toBe(true);
  });

  it('opens a new window after it elapses', () => {
    const { limiter, advance } = make();
    for (let i = 0; i < 4; i++) limiter.allow('1.1.1.1');
    advance(10);
    expect(limiter.allow('1.1.1.1')).toBe(true);
  });

  it('keeps memory bounded under a flood of distinct ips', () => {
    const { limiter } = make(3, 10, 50);
    for (let i = 0; i < 500; i++) limiter.allow(`10.0.0.${i}`);
    expect(limiter.size).toBeLessThanOrEqual(50);
  });
});
