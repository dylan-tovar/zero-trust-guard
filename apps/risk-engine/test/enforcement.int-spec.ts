import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { AuditVerifier } from '../src/audit/audit-verifier.js';
import { EnforcementService } from '../src/engine/enforcement.service.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { RecoveryService } from '../src/engine/recovery.service.js';
import { send, settled } from './support/events.js';
import { eventually } from './support/eventually.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

/** Events sent so far in a file; `settled` waits for all of them. */
let sent = 0;
async function deliver(t: TestEngine, ...events: Parameters<typeof send>[1][]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

const scoreOf = (t: TestEngine, sid: string) => t.redis.get(`${t.redisPrefix}score:sid:${sid}`);
const enumerate = (sid: string, n: number) => Array.from({ length: n }, (_, i) => ({ sid, path: `/orders/${i + 1}`, status: 404, reason: 'not_owner' }));
const incidents = async (t: TestEngine, sid: string) =>
  (await t.db.pool.query('SELECT action, score, rules, ip FROM engine.incidents WHERE sid = $1 ORDER BY id', [sid])).rows;

describe('scoring and enforcement (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, REFERENCE_POLICY);
  });
  afterAll(() => t.close());

  it('takes points for enumeration and repeated failures, and records which rules and when', async () => {
    await deliver(t, ...enumerate('s_enum', 9));
    expect(await scoreOf(t, 's_enum')).toBeNull(); // nine refused resources are not yet an attack
    await deliver(t, ...enumerate('s_enum', 10).slice(9));
    expect(await scoreOf(t, 's_enum')).toBe('50'); // 100 - 30 (enumeration) - 20 (repeated failures)

    const [incident, ...rest] = await incidents(t, 's_enum');
    expect(rest).toEqual([]);
    expect(incident).toMatchObject({ action: 'penalize', score: 50 });
    expect(incident.rules.map((r: { rule: string }) => r.rule).sort()).toEqual(['enumeration', 'repeatedFailures']);
    expect(incident.rules[0]).toMatchObject({ points: expect.any(Number), at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) });
    const audited = await t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'penalize'");
    expect(audited.rows[0].content).toMatchObject({ sid: 's_enum', score: 50 });
  });

  it('blocks and revokes when the score falls below the threshold, with every rule that contributed', async () => {
    await deliver(t, { sid: 's_enum', status: 401, reason: 'replay' }); // 50 - 50 = 0
    expect(await t.redis.exists(`${t.redisPrefix}block:sid:s_enum`)).toBe(1);
    expect(await scoreOf(t, 's_enum')).toBe('0');
    await eventually(async () => {
      const { rows } = await t.db.pool.query("SELECT status, revoke_reason FROM engine.sessions WHERE sid = 's_enum'");
      expect(rows).toEqual([{ status: 'revoked', revoke_reason: 'score_below_threshold' }]);
    });
    const block = (await incidents(t, 's_enum')).find((i) => i.action === 'block_session');
    expect(block.rules.map((r: { rule: string }) => r.rule).sort()).toEqual(['enumeration', 'repeatedFailures', 'replay']);
    const audited = await t.db.pool.query("SELECT actor FROM engine.audit_log WHERE action = 'block_session'");
    expect(audited.rows).toEqual([{ actor: 'engine' }]);
    expect(await t.app.get(AuditVerifier, { strict: false }).verify()).toMatchObject({ ok: true, failures: [] });
  });

  it('leaves a revoked session alone: no more points, no second block, no recovery', async () => {
    await deliver(t, { sid: 's_enum', status: 401, reason: 'replay' }, ...enumerate('s_enum', 12));
    expect(await scoreOf(t, 's_enum')).toBe('0');
    expect((await incidents(t, 's_enum')).filter((i) => i.action === 'block_session')).toHaveLength(1);
    await t.app.get(RecoveryService, { strict: false }).tick(Date.now() + 3_600_000);
    expect(await scoreOf(t, 's_enum')).toBe('0');
  });

  it('does not change the score for a repeated event, and counts a burst of replays once', async () => {
    const eventId = 'e_replay_once';
    await deliver(t, { sid: 's_dup', status: 401, reason: 'replay', eventId }, { sid: 's_dup', status: 401, reason: 'replay', eventId });
    expect(await scoreOf(t, 's_dup')).toBe('50');
    // A different event with the same signal inside the window is a cooldown, not a second penalty.
    await deliver(t, { sid: 's_dup', status: 401, reason: 'replay' });
    expect(await scoreOf(t, 's_dup')).toBe('50');
  });

  it('scores each session on its own', async () => {
    await deliver(t, { sid: 's_a', status: 401, reason: 'replay' }, { sid: 's_b', status: 200 });
    expect(await scoreOf(t, 's_a')).toBe('50');
    expect(await scoreOf(t, 's_b')).toBeNull();
  });

  it('takes 10 points when a session suddenly changes address', async () => {
    await deliver(t, { sid: 's_net', ip: '203.0.113.7' }, { sid: 's_net', ip: '198.51.100.9' });
    expect(await scoreOf(t, 's_net')).toBe('90');
    expect((await incidents(t, 's_net'))[0].rules[0]).toMatchObject({ rule: 'networkChange', points: 10 });
  });

  it('does not score events that carry no session', async () => {
    await deliver(t, { status: 401, reason: 'replay' });
    const { rows } = await t.db.pool.query('SELECT count(*)::int AS n FROM engine.incidents WHERE sid IS NULL');
    expect(rows[0].n).toBe(0);
  });

  it('gives points back gradually when a session goes quiet', async () => {
    await deliver(t, { sid: 's_rec', status: 401, reason: 'replay' }); // 50
    const recovery = t.app.get(RecoveryService, { strict: false });
    await recovery.tick(Date.now() + 30_000); // not yet a full interval
    expect(await scoreOf(t, 's_rec')).toBe('50');
    await recovery.tick(Date.now() + 61_000);
    expect(await scoreOf(t, 's_rec')).toBe('55');
    await recovery.tick(Date.now() + 122_000);
    expect(await scoreOf(t, 's_rec')).toBe('60');
  });

  it('applies a policy published later: an allowlisted address is never scored', async () => {
    await t.app.get(PolicyRepository, { strict: false }).publish({ ...REFERENCE_POLICY, allowlist: { ips: ['192.0.2.50'] } }, 'test');
    await t.app.get(PolicyProvider, { strict: false }).refresh();
    expect(t.app.get(PolicyProvider, { strict: false }).current().version).toBeGreaterThan(1);
    await deliver(t, { sid: 's_trusted', ip: '192.0.2.50', status: 401, reason: 'replay' }, { sid: 's_untrusted', ip: '192.0.2.51', status: 401, reason: 'replay' });
    expect(await scoreOf(t, 's_trusted')).toBeNull();
    expect(await scoreOf(t, 's_untrusted')).toBe('50');
  });

  it('finishes recording a block that Redis enforced but PostgreSQL did not get', async () => {
    const enforcement = t.app.get(EnforcementService, { strict: false });
    const block = { sid: 's_pending', ip: '203.0.113.9', score: 4, hits: [{ rule: 'replay', points: 50, at: '2026-12-05T15:00:00.000Z' }], policyVersion: 1, at: '2026-12-05T15:00:00.000Z' };
    await t.redis.hset(`${t.redisPrefix}engine:pending:blocks`, 's_pending', JSON.stringify(block));
    expect(await enforcement.reconcile()).toBe(1);
    expect((await incidents(t, 's_pending')).map((i) => i.action)).toEqual(['block_session']);
    expect(await t.redis.hlen(`${t.redisPrefix}engine:pending:blocks`)).toBe(0);
    // Running it again writes nothing twice.
    await t.redis.hset(`${t.redisPrefix}engine:pending:blocks`, 's_pending', JSON.stringify(block));
    await enforcement.reconcile();
    expect(await incidents(t, 's_pending')).toHaveLength(1);
    expect(await t.redis.hlen(`${t.redisPrefix}engine:pending:blocks`)).toBe(0);
  });
});
