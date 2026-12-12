import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { Public, MinTrustScore, LoginRoute } from './decorators';
import { resolveRoutePolicy } from './route-policy';

class Ctrl {
  @MinTrustScore(70)
  sensitive() {}
  @Public()
  open() {}
  plain() {}
  @LoginRoute()
  login() {}
  @MinTrustScore(0)
  zero() {}
}

const get = (k: keyof Ctrl) => resolveRoutePolicy((key, targets) => {
  for (const t of targets) {
    const v = Reflect.getMetadata(key, t);
    if (v !== undefined) return v;
  }
  return undefined;
}, [Ctrl.prototype[k], Ctrl]);

describe('resolveRoutePolicy', () => {
  it('sensitive = @MinTrustScore(n>0)', () => {
    expect(get('sensitive')).toEqual({ kind: 'sensitive', minScore: 70 });
  });
  it('@LoginRoute needs no credentials: the route is public', () => {
    expect(get('login')).toEqual({ kind: 'public', minScore: 0 });
  });
  it('@Public marks the route public', () => {
    expect(get('open')).toEqual({ kind: 'public', minScore: 0 });
  });
  it('undecorated routes are low risk', () => {
    expect(get('plain')).toEqual({ kind: 'low-risk', minScore: 0 });
  });
  it('MinTrustScore(0) is not sensitive', () => {
    expect(get('zero')).toEqual({ kind: 'low-risk', minScore: 0 });
  });
  it('rejects invalid scores', () => {
    expect(() => MinTrustScore(101)).toThrow();
    expect(() => MinTrustScore(-1)).toThrow();
    expect(() => MinTrustScore(Number.NaN)).toThrow();
  });
});
