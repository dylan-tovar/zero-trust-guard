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
