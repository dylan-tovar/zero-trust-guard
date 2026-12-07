import { AuditVerifier } from '../src/audit/audit-verifier.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { eventually } from './support/eventually.js';
import { send, settled } from './support/events.js';
import { internal } from './support/internal.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

const intent = { operator: 'ana', reason: 'calibrating after the purple-bench run' };
const enumerate = (sid: string, ip: string) => Array.from({ length: 10 }, (_, i) => ({ sid, ip, path: `/orders/${i + 1}`, status: 404, reason: 'not_owner' }));

describe('internal API: allowlist and policies (integration)', () => {
  let t: TestEngine;
  let sent = 0;
  beforeAll(async () => {
    t = await bootTestEngine({}, REFERENCE_POLICY);
  });
  afterAll(() => t.close());

  const active = async () => (await internal(t, 'GET', '/policies?limit=1')).body.items[0];
  const scoreOf = (sid: string) => t.redis.get(`${t.redisPrefix}score:sid:${sid}`);
  const deliver = async (...events: Parameters<typeof send>[1][]) => {
    expect((await send(t, ...events)).status).toBe(202);
    sent += events.length;
    await settled(t, sent);
  };

  it('requires the console key', async () => {
    for (const [method, path] of [['GET', '/policies'], ['POST', '/policies'], ['GET', '/allowlist'], ['POST', '/allowlist'], ['DELETE', '/allowlist/203.0.113.7']] as const) {
      expect((await internal(t, method, path, { key: null, body: method === 'GET' ? undefined : intent })).status).toBe(401);
    }
  });

  it('lists the versions, newest first, the first being the active one', async () => {
    const { status, body } = await internal(t, 'GET', '/policies');
    expect(status).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ version: 1, author: 'system', reason: null, thresholds: { blockBelow: 20 }, allowlist: { ips: [] } });
  });

  describe('allowlist (CON-03)', () => {
    it('trusts an address by publishing a new version, with who and why in the audit log', async () => {
      const res = await internal(t, 'POST', '/allowlist', { body: { ...intent, ip: '198.51.100.20' } });
      expect([res.status, res.body]).toEqual([201, { version: 2, ips: ['198.51.100.20'] }]);
      expect((await internal(t, 'GET', '/allowlist')).body).toEqual({ version: 2, ips: ['198.51.100.20'] });
      expect(await active()).toMatchObject({ version: 2, author: 'ana', reason: intent.reason });
      const { rows } = await t.db.pool.query("SELECT actor, content FROM engine.audit_log WHERE action = 'allowlist_add'");
      expect(rows).toEqual([{ actor: 'operator:ana', content: expect.objectContaining({ ip: '198.51.100.20', version: 2, previousVersion: 1, reason: intent.reason }) }]);
    });

    it('an allowed address is not scored, while the same behavior from another one is', async () => {
      await deliver(...enumerate('s_trusted', '198.51.100.20'));
      await deliver(...enumerate('s_other', '203.0.113.7'));
      expect(await scoreOf('s_trusted')).toBeNull();
      expect(await scoreOf('s_other')).toBe('50');
    });

    it('stops trusting it once it is removed', async () => {
      const res = await internal(t, 'DELETE', '/allowlist/198.51.100.20', { body: intent });
      expect([res.status, res.body]).toEqual([200, { version: 3, ips: [] }]);
      await deliver(...enumerate('s_untrusted', '198.51.100.20').map((e, i) => ({ ...e, path: `/invoices/${i}` })));
      expect(await scoreOf('s_untrusted')).toBe('50');
    });

    it('answers 409 for a repeat, 404 for an unknown address and 400 for a bad one', async () => {
      expect((await internal(t, 'POST', '/allowlist', { body: { ...intent, ip: '192.0.2.1' } })).status).toBe(201);
      expect((await internal(t, 'POST', '/allowlist', { body: { ...intent, ip: '192.0.2.1' } })).status).toBe(409);
      expect((await internal(t, 'DELETE', '/allowlist/192.0.2.99', { body: intent })).status).toBe(404);
      expect((await internal(t, 'POST', '/allowlist', { body: { ...intent, ip: 'office' } })).status).toBe(400);
      expect((await internal(t, 'POST', '/allowlist', { body: intent })).status).toBe(400);
      expect((await internal(t, 'DELETE', '/allowlist/office', { body: intent })).status).toBe(400);
      expect((await internal(t, 'POST', '/allowlist', { body: { ip: '192.0.2.2', operator: 'ana' } })).status).toBe(400);
    });

    it('handles IPv6 addresses', async () => {
      expect((await internal(t, 'POST', '/allowlist', { body: { ...intent, ip: '2001:db8::7' } })).body.ips).toContain('2001:db8::7');
      expect((await internal(t, 'DELETE', '/allowlist/2001:db8::7', { body: intent })).status).toBe(200);
    });
  });

  describe('policies (CON-04)', () => {
    it('a new version is stored with its author and reason, and the engine uses it', async () => {
      const current = await active();
      const stricter = { ...current.thresholds, blockBelow: 60 };
      const res = await internal(t, 'POST', '/policies', {
        body: { ...intent, baseVersion: current.version, rules: current.rules, thresholds: stricter, allowlist: current.allowlist },
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ version: current.version + 1, author: 'ana', reason: intent.reason, thresholds: { blockBelow: 60 } });

      // With the old threshold (20) a score of 50 is only a penalty; with 60 it is a block. No restart, no wait.
      await deliver(...enumerate('s_strict', '203.0.113.99'));
      await eventually(async () => expect(await t.redis.exists(`${t.redisPrefix}block:sid:s_strict`)).toBe(1));
      const audited = await t.db.pool.query("SELECT actor, content FROM engine.audit_log WHERE action = 'policy_published'");
      expect(audited.rows[0]).toMatchObject({ actor: 'operator:ana', content: { version: current.version + 1, reason: intent.reason } });
    });

    it('refuses a version built on one that is no longer active, and says which is', async () => {
      const current = await active();
      const res = await internal(t, 'POST', '/policies', {
        body: { ...intent, baseVersion: current.version - 1, rules: current.rules, thresholds: current.thresholds, allowlist: current.allowlist },
      });
      expect([res.status, res.body]).toEqual([409, { error: 'stale_policy', activeVersion: current.version }]);
      expect((await active()).version).toBe(current.version);
    });

    it('lets only one of two simultaneous changes through', async () => {
      const current = await active();
      const attempt = (blockBelow: number) =>
        internal(t, 'POST', '/policies', {
          body: { ...intent, baseVersion: current.version, rules: current.rules, thresholds: { ...current.thresholds, blockBelow }, allowlist: current.allowlist },
        });
      const results = await Promise.all([attempt(30), attempt(40)]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      expect((await active()).version).toBe(current.version + 1);
    });

    it('refuses an invalid policy and lists every problem, without storing anything', async () => {
      const current = await active();
      const res = await internal(t, 'POST', '/policies', {
        body: {
          ...intent,
          baseVersion: current.version,
          rules: { ...current.rules, replay: { enabled: 'yes', points: 500, threshold: 0, windowSeconds: 60 } },
          thresholds: { ...current.thresholds, blockBelow: 101 },
          allowlist: { ips: ['x'] },
        },
      });
      expect(res.status).toBe(400);
      expect(res.body.problems).toEqual(
        expect.arrayContaining([
          'rules.replay.enabled must be a boolean',
          'rules.replay.points must be an integer from 0 to 100',
          'rules.replay.threshold must be an integer of at least 1',
          'thresholds.blockBelow must be an integer from 0 to 100',
          'allowlist.ips must be a list of IP addresses',
        ]),
      );
      expect((await active()).version).toBe(current.version);
    });

    it('refuses a write without operator, reason or base version', async () => {
      const current = await active();
      const content = { rules: current.rules, thresholds: current.thresholds, allowlist: current.allowlist };
      expect((await internal(t, 'POST', '/policies', { body: { ...content, baseVersion: current.version } })).status).toBe(400);
      expect((await internal(t, 'POST', '/policies', { body: { ...content, ...intent } })).status).toBe(400);
      expect((await internal(t, 'POST', '/policies', { body: { ...content, ...intent, baseVersion: '1' } })).status).toBe(400);
    });

    it('pages through the versions and keeps the audit chain valid', async () => {
      const first = (await internal(t, 'GET', '/policies?limit=2')).body;
      expect(first.items).toHaveLength(2);
      expect(first.items[0].version).toBeGreaterThan(first.items[1].version);
      expect(first.nextBefore).toBe(first.items[1].version);
      const second = (await internal(t, 'GET', `/policies?limit=2&before=${first.nextBefore}`)).body;
      expect(second.items[0].version).toBeLessThan(first.nextBefore);
      expect(DEFAULT_POLICY.thresholds.blockBelow).toBe(20);
      expect(await t.app.get(AuditVerifier, { strict: false }).verify()).toMatchObject({ ok: true });
    });
  });
});
