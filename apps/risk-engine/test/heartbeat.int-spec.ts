import { eventually } from './support/eventually.js';
import { bootTestEngine } from './support/test-engine.js';

describe('heartbeat (integration)', () => {
  it('beats while the engine runs, expires on its own, and is withdrawn on a clean stop', async () => {
    const t = await bootTestEngine({ HEARTBEAT_INTERVAL_SECONDS: '1', HEARTBEAT_TTL_SECONDS: '3' });
    const key = `${t.redisPrefix}engine:heartbeat`;
    expect(await t.redis.exists(key)).toBe(1);
    expect(await t.redis.ttl(key)).toBeLessThanOrEqual(3);
    await t.redis.expire(key, 1); // what an engine that died would leave behind
    await eventually(async () => expect(await t.redis.ttl(key)).toBeGreaterThan(1)); // renewed by the next beat
    await t.app.close();
    expect(await t.redis.exists(key)).toBe(0);
    await t.close({ appClosed: true });
  });

  it('says nothing about an engine that is not running', async () => {
    const t = await bootTestEngine();
    await t.app.close();
    expect(await t.redis.exists(`${t.redisPrefix}engine:heartbeat`)).toBe(0);
    await t.close({ appClosed: true });
  });
});
