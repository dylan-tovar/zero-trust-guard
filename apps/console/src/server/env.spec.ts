import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.ts';

const base = { DATABASE_URL: 'postgresql://u:p@localhost/db', ENGINE_URL: 'http://engine:4000/', CONSOLE_KEY: 'a-long-enough-key' };

describe('validateEnv', () => {
  it('has no lab unless LAB_URL says where it is', () => {
    expect(validateEnv(base).LAB_URL).toBeUndefined();
    expect(validateEnv({ ...base, LAB_URL: '' }).LAB_URL).toBeUndefined();
    expect(validateEnv({ ...base, LAB_URL: 'http://localhost:3000/lab' }).LAB_URL).toBe('http://localhost:3000/lab');
    expect(() => validateEnv({ ...base, LAB_URL: 'javascript:alert(1)' })).toThrow(/LAB_URL/);
  });

  it('applies defaults, trims the trailing slash of the engine URL and treats empty variables as unset', () => {
    const env = validateEnv({ ...base, SESSION_IDLE_MINUTES: '', MIGRATIONS_DIR: '' });
    expect(env).toMatchObject({ NODE_ENV: 'development', ENGINE_URL: 'http://engine:4000', SESSION_IDLE_MINUTES: 30, SESSION_MAX_HOURS: 8 });
    expect(env.MIGRATIONS_DIR).toBeUndefined();
  });

  it('lists every problem at once', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL.*ENGINE_URL.*CONSOLE_KEY/);
  });

  it.each([
    ['a short key', { CONSOLE_KEY: 'short' }, /CONSOLE_KEY/],
    ['a key shorter than 32 characters in production', { NODE_ENV: 'production' }, /at least 32 characters in production/],
    ['an engine URL that is not a URL', { ENGINE_URL: 'engine' }, /ENGINE_URL/],
    ['an engine URL with another protocol', { ENGINE_URL: 'ftp://engine' }, /http or https/],
    ['an unknown environment', { NODE_ENV: 'staging' }, /NODE_ENV/],
    ['a session length that is not a number', { SESSION_MAX_HOURS: 'eight' }, /SESSION_MAX_HOURS/],
    ['an idle time of zero', { SESSION_IDLE_MINUTES: '0' }, /SESSION_IDLE_MINUTES/],
  ])('refuses %s', (_name, extra, message) => {
    expect(() => validateEnv({ ...base, ...extra })).toThrow(message);
  });

  it('accepts a long key in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', CONSOLE_KEY: 'k'.repeat(32) })).not.toThrow();
  });
});
