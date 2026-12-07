import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  it('applies defaults and converts numbers', () => {
    const env = validateEnv({ DATABASE_URL: 'postgresql://u:p@localhost/db', PORT: '4010' });
    expect(env).toMatchObject({ PORT: 4010, NODE_ENV: 'development', LOG_LEVEL: 'info', REDIS_URL: 'redis://localhost:6379' });
  });

  it('refuses to start without DATABASE_URL and names it', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('lists every problem at once', () => {
    expect(() => validateEnv({ PORT: '70000', LOG_LEVEL: 'loud' })).toThrow(/DATABASE_URL.*PORT.*LOG_LEVEL|PORT.*DATABASE_URL/s);
  });
});

describe('ZERO_TRUST_DISABLED', () => {
  const base = { DATABASE_URL: 'postgresql://x:y@localhost:5432/z' };

  it('is off by default and accepted outside production', () => {
    expect(validateEnv(base).ZERO_TRUST_DISABLED).toBe('false');
    expect(validateEnv({ ...base, ZERO_TRUST_DISABLED: 'true' }).ZERO_TRUST_DISABLED).toBe('true');
  });

  it('refuses to boot a production app without the guard', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', ZERO_TRUST_DISABLED: 'true' })).toThrow(/ZERO_TRUST_DISABLED/);
  });

  it('refuses a value that is not true or false', () => {
    expect(() => validateEnv({ ...base, ZERO_TRUST_DISABLED: 'yes' })).toThrow(/ZERO_TRUST_DISABLED/);
  });
});
