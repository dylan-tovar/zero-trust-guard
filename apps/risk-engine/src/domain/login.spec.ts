import { FakeSignals } from '../../test/support/fake-signals.js';
import type { GuardEvent } from './event.js';
import { evaluateLogin } from './login.js';
import { DEFAULT_POLICY, type Policy } from './policy.js';

const policy: Policy = {
  ...DEFAULT_POLICY,
  thresholds: { ...DEFAULT_POLICY.thresholds, loginSprayAccounts: 5, loginSprayWindowSeconds: 60 },
  version: 1,
  author: 'test',
  reason: null,
  createdAt: new Date(0),
};
let n = 0;
const attempt = (account: string, over: Partial<GuardEvent> = {}): GuardEvent => ({
  eventId: `e_${(n += 1)}`,
  ts: '2026-12-05T15:00:01Z',
  ip: '203.0.113.7',
  method: 'POST',
  path: '/auth/login',
  status: 401,
  login: true,
  account,
  ...over,
});

describe('evaluateLogin', () => {
  let signals: FakeSignals;
  const run = (e: GuardEvent, p: Policy = policy) => evaluateLogin(e, p, signals);
  beforeEach(() => {
    signals = new FakeSignals();
  });

  it('fires on the fifth different account failing from one address, not before', async () => {
    for (let i = 1; i <= 4; i += 1) expect(await run(attempt(`a${i}`))).toBeNull();
    expect(await run(attempt('a5'))).toEqual({ rule: 'loginSpray', ip: '203.0.113.7', accounts: 5 });
  });

  it('does not count one account failing again and again', async () => {
    for (let i = 0; i < 30; i += 1) expect(await run(attempt('a1'))).toBeNull();
  });

  it('fires once per window, then again after it', async () => {
    for (let i = 1; i <= 5; i += 1) await run(attempt(`a${i}`));
    expect(await run(attempt('a6'))).toBeNull();
    signals.advance(61);
    for (let i = 1; i <= 4; i += 1) expect(await run(attempt(`b${i}`))).toBeNull();
    expect(await run(attempt('b5'))).toMatchObject({ rule: 'loginSpray' });
  });

  it('counts a failed attempt only: not a success, a rate limit, or a refusal the SDK itself made', async () => {
    for (let i = 1; i <= 10; i += 1) await run(attempt(`ok${i}`, { status: 200 }));
    for (let i = 1; i <= 10; i += 1) await run(attempt(`rl${i}`, { status: 429 }));
    for (let i = 1; i <= 10; i += 1) await run(attempt(`bl${i}`, { status: 403, reason: 'blocked' }));
    expect(await run(attempt('a1'))).toBeNull();
  });

  it('ignores what is not a login with an address and an account', async () => {
    for (let i = 1; i <= 10; i += 1) {
      expect(await run(attempt(`a${i}`, { login: undefined }))).toBeNull();
      expect(await run(attempt(`a${i}`, { ip: undefined }))).toBeNull();
      expect(await run(attempt(`a${i}`, { account: undefined }))).toBeNull();
    }
  });

  it('keeps addresses apart', async () => {
    for (let i = 1; i <= 4; i += 1) await run(attempt(`a${i}`));
    expect(await run(attempt('a5', { ip: '198.51.100.9' }))).toBeNull();
  });

  it('is switched off with a threshold of 0', async () => {
    const off = { ...policy, thresholds: { ...policy.thresholds, loginSprayAccounts: 0 } };
    for (let i = 1; i <= 20; i += 1) expect(await run(attempt(`a${i}`), off)).toBeNull();
  });
});
