import type { PolicyContent } from '../src/domain/policy.js';
import { send, settled, type EventInput } from './support/events.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

let sent = 0;
let attacks = 0;
async function deliver(t: TestEngine, ...events: EventInput[]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

/** One replay blocks a session. Account memory is off so only the address rules are in play. */
const policy = (thresholds: Partial<PolicyContent['thresholds']> = {}): PolicyContent => ({
  ...REFERENCE_POLICY,
  rules: { ...REFERENCE_POLICY.rules, replay: { enabled: true, points: 90, threshold: 1, windowSeconds: 60 } },
  thresholds: { ...REFERENCE_POLICY.thresholds, userBlockSessions: 0, ...thresholds },
});

const healthy = (t: TestEngine, ip: string, n: number) =>
  deliver(t, ...Array.from({ length: n }, (_, i) => ({ sid: `ok_${ip}_${i}`.replaceAll(':', '_'), sub: `neighbour-${i}`, ip })));
/** Each id gets one session blocked from `ip`. */
async function attack(t: TestEngine, ip: string, subs: string[]): Promise<void> {
  for (const sub of subs) await deliver(t, { sid: `bad_${(attacks += 1)}`, sub, ip, status: 401, reason: 'replay' });
}
const ipBlocked = async (t: TestEngine, ip: string) => (await t.redis.exists(`${t.redisPrefix}block:ip:${ip}`)) === 1;

describe('addresses shared by many users (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy({ ipBlockMaxAccounts: 5 }));
  });
  afterAll(() => t.close());

  it('does not lock out a crowded address for a few bad accounts', async () => {
    await healthy(t, '198.51.100.1', 10);
    await attack(t, '198.51.100.1', ['m1', 'm2', 'm3']);
    expect(await ipBlocked(t, '198.51.100.1')).toBe(false);
  });

  it('blocks an address where the bad accounts are most of them', async () => {
    await healthy(t, '198.51.100.2', 2);
    await attack(t, '198.51.100.2', ['m1', 'm2', 'm3']);
    expect(await ipBlocked(t, '198.51.100.2')).toBe(true);
  });

  it('counts accounts, not sessions: one user cannot take down an address', async () => {
    await attack(t, '198.51.100.3', ['mallory', 'mallory', 'mallory', 'mallory']);
    expect(await ipBlocked(t, '198.51.100.3')).toBe(false);
  });

  it('blocks past the absolute limit however crowded the address is', async () => {
    await healthy(t, '198.51.100.4', 20);
    await attack(t, '198.51.100.4', ['m1', 'm2', 'm3', 'm4']);
    expect(await ipBlocked(t, '198.51.100.4')).toBe(false);
    await attack(t, '198.51.100.4', ['m1', 'm2', 'm3', 'm4', 'm5'].slice(4));
    expect(await ipBlocked(t, '198.51.100.4')).toBe(true);
  });
});

describe('addresses with the share check switched off (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy({ ipBlockMinShare: 0 }));
  });
  afterAll(() => t.close());

  it('keeps the old behaviour: three blocked sessions block the address', async () => {
    await healthy(t, '198.51.100.5', 10);
    await attack(t, '198.51.100.5', ['mallory', 'mallory', 'mallory']);
    expect(await ipBlocked(t, '198.51.100.5')).toBe(true);
  });
});
