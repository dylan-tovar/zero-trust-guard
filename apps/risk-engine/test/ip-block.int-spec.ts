import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { send, settled } from './support/events.js';
import { eventually } from './support/eventually.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

let sent = 0;
async function deliver(t: TestEngine, ...events: Parameters<typeof send>[1][]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

describe('IP blocks (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await bootTestEngine();
    // A replay alone is enough to block, so the test does not need long scenarios.
    const policy = { ...DEFAULT_POLICY, rules: { ...DEFAULT_POLICY.rules, replay: { ...DEFAULT_POLICY.rules.replay, points: 100 } } };
    await t.app.get(PolicyRepository, { strict: false }).publish(policy, 'test');
    await t.app.get(PolicyProvider, { strict: false }).refresh();
  });
  afterAll(() => t.close());

  it('blocks an address only after several different sessions from it were blocked', async () => {
    const ip = '198.51.100.77';
    await deliver(t, { sid: 'p_1', ip, status: 401, reason: 'replay' }, { sid: 'p_2', ip, status: 401, reason: 'replay' });
    expect(await t.redis.exists(`${t.redisPrefix}block:sid:p_1`, `${t.redisPrefix}block:sid:p_2`)).toBe(2);
    expect(await t.redis.exists(`${t.redisPrefix}block:ip:${ip}`)).toBe(0); // two sessions behind one NAT are not an attack
    await deliver(t, { sid: 'p_3', ip, status: 401, reason: 'replay' });
    expect(await t.redis.exists(`${t.redisPrefix}block:ip:${ip}`)).toBe(1);
    await eventually(async () => {
      const { rows } = await t.db.pool.query("SELECT ip FROM engine.incidents WHERE action = 'block_ip'");
      expect(rows).toEqual([{ ip }]);
    });
  });
});

