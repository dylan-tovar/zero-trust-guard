import { describe, expect, it } from 'vitest';
import { validateOptions } from './validate-options';
import type { ZeroTrustOptions } from './options';

const base: ZeroTrustOptions = { redis: { url: 'redis://localhost:6379' } };
const accessToken = { issuer: 'https://auth.test', audience: 'api', key: new Uint8Array(32) };

describe('validateOptions', () => {
  it('applies defaults in observe mode', () => {
    const o = validateOptions(base);
    expect(o.mode).toBe('observe');
    expect(o.onEngineDown).toBe('fail-closed-sensitive');
    expect(o.dpop).toEqual({ iatToleranceSeconds: 60, jtiTtlSeconds: 150, algorithms: ['ES256'] });
    expect(o.rate).toEqual({ limit: 100, windowSeconds: 60, ipLimit: 1000 });
    expect(o.redis.keyPrefix).toBe('');
  });

  it('requires a redis url', () => {
    expect(() => validateOptions({} as ZeroTrustOptions)).toThrow(/redis\.url/);
  });

  it('rejects an unknown mode', () => {
    expect(() => validateOptions({ ...base, mode: 'strict' as never })).toThrow(/mode/);
  });

  it('full mode requires accessToken and publicOrigin', () => {
    expect(() => validateOptions({ ...base, mode: 'full', publicOrigin: 'https://a.test' })).toThrow(/accessToken/);
    expect(() => validateOptions({ ...base, mode: 'full', accessToken })).toThrow(/publicOrigin/);
    expect(() =>
      validateOptions({ ...base, mode: 'full', accessToken, publicOrigin: 'https://a.test' }),
    ).not.toThrow();
  });

  it('accessToken issuer and audience must not be empty (an empty env var would reject every token silently)', () => {
    const full = { ...base, mode: 'full' as const, publicOrigin: 'https://a.test' };
    expect(() => validateOptions({ ...full, accessToken: { ...accessToken, issuer: '' } })).toThrow(/accessToken\.issuer/);
    expect(() => validateOptions({ ...full, accessToken: { ...accessToken, audience: '' } })).toThrow(/accessToken\.audience/);
  });

  it('publicOrigin must be a bare http(s) origin', () => {
    for (const bad of ['api.test', 'https://a.test/path', 'https://a.test?x=1', 'ftp://a.test']) {
      expect(() => validateOptions({ ...base, publicOrigin: bad })).toThrow(/publicOrigin/);
    }
    expect(validateOptions({ ...base, publicOrigin: 'https://a.test/' }).publicOrigin).toBe('https://a.test');
  });

  it('jti ttl must cover the whole iat window', () => {
    expect(() =>
      validateOptions({ ...base, dpop: { iatToleranceSeconds: 60, jtiTtlSeconds: 100 } }),
    ).toThrow(/jtiTtlSeconds/);
  });

  it('rejects non-positive rate values and empty algorithms', () => {
    expect(() => validateOptions({ ...base, rate: { limit: 0 } })).toThrow(/rate\.limit/);
    expect(() => validateOptions({ ...base, rate: { windowSeconds: -1 } })).toThrow(/rate\.windowSeconds/);
    expect(() => validateOptions({ ...base, dpop: { algorithms: [] } })).toThrow(/algorithms/);
  });

  it('rejects "none" and symmetric algorithms for DPoP', () => {
    expect(() => validateOptions({ ...base, dpop: { algorithms: ['HS256' as never] } })).toThrow(/algorithms/);
  });
});
