import { validateEnv } from './env.validation.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost/db', ENGINE_KEY: 'a-long-enough-key' };

describe('validateEnv', () => {
  it('applies defaults and treats empty variables as unset', () => {
    const env = validateEnv({ ...base, WEBHOOK_URL: '', WEBHOOK_SECRET: '' });
    expect(env).toMatchObject({ PORT: 4000, REDIS_URL: 'redis://localhost:6379', HEARTBEAT_TTL_SECONDS: 15 });
    expect(env.WEBHOOK_URL).toBeUndefined();
  });

  it('refuses a missing engine key', () => {
    expect(() => validateEnv({ DATABASE_URL: base.DATABASE_URL })).toThrow(/ENGINE_KEY/);
  });

  it('demands a long engine key in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/at least 32 characters/);
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', ENGINE_KEY: 'k'.repeat(32) })).not.toThrow();
  });

  it('demands a secret when a webhook is configured', () => {
    expect(() => validateEnv({ ...base, WEBHOOK_URL: 'http://hooks.local/x' })).toThrow(/WEBHOOK_SECRET/);
  });

  it('refuses a heartbeat that expires before the next beat', () => {
    expect(() => validateEnv({ ...base, HEARTBEAT_INTERVAL_SECONDS: '10', HEARTBEAT_TTL_SECONDS: '10' })).toThrow(/HEARTBEAT_TTL/);
  });
});
