import { FakeSignals } from '../../test/support/fake-signals.js';
import type { GuardEvent } from './event.js';
import { evaluateLogin } from './login.js';
import { DEFAULT_POLICY, type Policy } from './policy.js';

const policy: Policy = {
  ...DEFAULT_POLICY,
  thresholds: { ...DEFAULT_POLICY.thresholds, loginSprayAccounts: 5, loginSprayWindowSeconds: 60, loginStuffingIps: 4, loginStuffingWindowSeconds: 60 },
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

describe('evaluateLogin: spraying', () => {
  let signals: FakeSignals;
  const run = async (e: GuardEvent, p: Policy = policy) => (await evaluateLogin(e, p, signals)).find((f) => f.rule === 'loginSpray') ?? null;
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

  it('does not count a sign-in that never got an answer: a client that left (499) or a timeout (408)', async () => {
    // A stalled backend makes every client behind one address give up; that says nothing about the credentials.
    for (let i = 1; i <= 10; i += 1) {
      expect(await run(attempt(`left${i}`, { status: 499 }))).toBeNull();
      expect(await run(attempt(`late${i}`, { status: 408 }))).toBeNull();
    }
    // The same address still gets caught once real refusals arrive: nothing above used up its window.
    for (let i = 1; i <= 4; i += 1) expect(await run(attempt(`real${i}`))).toBeNull();
    expect(await run(attempt('real5'))).toMatchObject({ rule: 'loginSpray' });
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

describe('evaluateLogin: stuffing', () => {
  let signals: FakeSignals;
  const run = async (e: GuardEvent, p: Policy = policy) => (await evaluateLogin(e, p, signals)).find((f) => f.rule === 'loginStuffing') ?? null;
  const from = (i: number, account = 'victim', over: Partial<GuardEvent> = {}) => attempt(account, { ip: `198.51.100.${i}`, ...over });
  beforeEach(() => {
    signals = new FakeSignals();
  });

  it('fires on the fourth different address failing on one account, not before', async () => {
    for (let i = 1; i <= 3; i += 1) expect(await run(from(i))).toBeNull();
    expect(await run(from(4))).toEqual({ rule: 'loginStuffing', account: 'victim', ips: 4 });
  });

  it('does not count one address failing again and again, or other accounts', async () => {
    for (let i = 0; i < 30; i += 1) expect(await run(from(1))).toBeNull();
    for (let i = 1; i <= 10; i += 1) expect(await run(from(i, `other${i}`))).toBeNull();
  });

  it('fires once per window, and only for failed attempts', async () => {
    for (let i = 1; i <= 4; i += 1) await run(from(i));
    expect(await run(from(5))).toBeNull();
    for (let i = 1; i <= 10; i += 1) expect(await run(from(i, 'fine', { status: 200 }))).toBeNull();
  });

  it('is switched off with a threshold of 0', async () => {
    const off = { ...policy, thresholds: { ...policy.thresholds, loginStuffingIps: 0 } };
    for (let i = 1; i <= 20; i += 1) expect(await run(from(i), off)).toBeNull();
  });

  it('reports both findings when one attempt tips an address and an account at once', async () => {
    const both = { ...policy, thresholds: { ...policy.thresholds, loginSprayAccounts: 2, loginStuffingIps: 2 } };
    await evaluateLogin(attempt('a1', { ip: '198.51.100.1' }), both, signals);
    await evaluateLogin(attempt('a2', { ip: '198.51.100.2' }), both, signals);
    const found = await evaluateLogin(attempt('a2', { ip: '198.51.100.1' }), both, signals);
    expect(found).toEqual([
      { rule: 'loginSpray', ip: '198.51.100.1', accounts: 2 },
      { rule: 'loginStuffing', account: 'a2', ips: 2 },
    ]);
  });
});
