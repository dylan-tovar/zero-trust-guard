import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionCookieName, sessionCookieOptions } from './cookie.ts';

describe('session cookie', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is HttpOnly, SameSite=Strict, site-wide, and expires with the session', () => {
    const expires = new Date('2026-12-08T00:00:00Z');
    expect(sessionCookieOptions(expires)).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/', expires });
  });

  it('is Secure and __Host- prefixed in production, with no Domain that would widen it', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(sessionCookieName()).toBe('__Host-ztg_console');
    const options = sessionCookieOptions(new Date());
    expect(options.secure).toBe(true);
    expect(options).not.toHaveProperty('domain');
  });

  it('works over plain HTTP in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(sessionCookieName()).toBe('ztg_console');
    expect(sessionCookieOptions(new Date()).secure).toBe(false);
  });
});
