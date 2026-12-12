import type { PolicyContent } from '../src/domain/policy.js';
import { send, settled, type EventInput } from './support/events.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

let sent = 0;
async function deliver(t: TestEngine, ...events: EventInput[]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

const policy = (allowlist: string[] = []): PolicyContent => ({
  ...REFERENCE_POLICY,
  thresholds: { ...REFERENCE_POLICY.thresholds, loginSprayAccounts: 5, loginSprayWindowSeconds: 60 },
  allowlist: { ips: allowlist },
});
/** A failed sign-in: no session, a hash of the account, and the 401 the application answered. */
const fail = (ip: string, i: number): EventInput => ({ ip, method: 'POST', path: '/auth/login', status: 401, login: true, account: `acct${i}` });
const ipBlocked = async (t: TestEngine, ip: string) => (await t.redis.exists(`${t.redisPrefix}block:ip:${ip}`)) === 1;

describe('password spraying (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy(['192.0.2.50']));
  });
  afterAll(() => t.close());

  it('blocks an address that fails to sign in as five different accounts, and records why', async () => {
    for (let i = 1; i <= 4; i += 1) await deliver(t, fail('198.51.100.20', i));
    expect(await ipBlocked(t, '198.51.100.20')).toBe(false);
    await deliver(t, fail('198.51.100.20', 5));
    expect(await ipBlocked(t, '198.51.100.20')).toBe(true);

    const incidents = await t.db.pool.query("SELECT action, sid, ip FROM engine.incidents WHERE ip = '198.51.100.20'");
    expect(incidents.rows).toEqual([{ action: 'block_ip', sid: null, ip: '198.51.100.20' }]);
    const blocks = await t.db.pool.query("SELECT kind, reason FROM engine.blocks WHERE value = '198.51.100.20'");
    expect(blocks.rows).toEqual([{ kind: 'ip', reason: 'login_spraying' }]);
    const audit = await t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'block_ip' AND content->>'ip' = '198.51.100.20'");
    expect(audit.rows[0].content).toMatchObject({ reason: 'login_spraying', detail: { accounts: 5, windowSeconds: 60 } });
    expect(audit.rows[0].content).not.toHaveProperty('triggeredBy');
  });

  it('does not block an address whose failures are one account, or whose attempts succeed', async () => {
    for (let i = 0; i < 10; i += 1) await deliver(t, { ...fail('198.51.100.21', 1) });
    for (let i = 1; i <= 10; i += 1) await deliver(t, { ...fail('198.51.100.22', i), status: 200 });
    expect(await ipBlocked(t, '198.51.100.21')).toBe(false);
    expect(await ipBlocked(t, '198.51.100.22')).toBe(false);
  });

  it('never blocks an allowlisted address', async () => {
    for (let i = 1; i <= 8; i += 1) await deliver(t, fail('192.0.2.50', i));
    expect(await ipBlocked(t, '192.0.2.50')).toBe(false);
  });
});

describe('credential stuffing (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, { ...policy(), thresholds: { ...policy().thresholds, loginStuffingIps: 4, loginStuffingWindowSeconds: 60 } });
  });
  afterAll(() => t.close());
  const from = (i: number, account = 'victim'): EventInput => ({ ip: `203.0.113.${i}`, method: 'POST', path: '/auth/login', status: 401, login: true, account });
  const reports = () => t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'login_stuffing'");

  it('reports an account that four different addresses failed on, and blocks nothing', async () => {
    for (let i = 1; i <= 3; i += 1) await deliver(t, from(i));
    expect((await reports()).rows).toHaveLength(0);
    await deliver(t, from(4));
    const { rows } = await reports();
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toMatchObject({ account: 'victim', addresses: 4, windowSeconds: 60 });
    for (let i = 1; i <= 4; i += 1) expect(await ipBlocked(t, `203.0.113.${i}`)).toBe(false);
    expect((await t.db.pool.query('SELECT 1 FROM engine.incidents')).rows).toHaveLength(0);
  });

  it('reports once per window, however many more addresses join', async () => {
    for (let i = 5; i <= 12; i += 1) await deliver(t, from(i));
    expect((await reports()).rows).toHaveLength(1);
  });
});

describe('password spraying with the check switched off (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, { ...policy(), thresholds: { ...policy().thresholds, loginSprayAccounts: 0 } });
  });
  afterAll(() => t.close());

  it('blocks nothing', async () => {
    for (let i = 1; i <= 8; i += 1) await deliver(t, fail('198.51.100.30', i));
    expect(await ipBlocked(t, '198.51.100.30')).toBe(false);
  });
});
