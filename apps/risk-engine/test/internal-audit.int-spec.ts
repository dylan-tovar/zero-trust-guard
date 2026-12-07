import { internal } from './support/internal.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

const intent = { operator: 'ana', reason: 'weekly check' };

describe('internal API: audit (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    // The anchor is written by hand below, so the periodic one stays out of the way.
    t = await bootTestEngine({ AUDIT_ANCHOR_INTERVAL_SECONDS: '3600' });
    // A few audited operator actions to look at.
    for (const ip of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) {
      expect((await internal(t, 'POST', '/allowlist', { body: { ...intent, ip } })).status).toBe(201);
    }
  });
  afterAll(() => t.close());

  const tamper = async (sql: string) => {
    // Only the table owner can do this, and it is exactly what the verification exists to catch.
    await t.db.pool.query('ALTER TABLE engine.audit_log DISABLE TRIGGER USER');
    try {
      await t.db.pool.query(sql);
    } finally {
      await t.db.pool.query('ALTER TABLE engine.audit_log ENABLE TRIGGER USER');
    }
  };

  it('requires the console key', async () => {
    expect((await internal(t, 'GET', '/audit', { key: null })).status).toBe(401);
    expect((await internal(t, 'POST', '/audit/verify', { key: null, body: intent })).status).toBe(401);
  });

  it('lists the records newest first, with their hashes, and filters and pages them', async () => {
    const { status, body } = await internal(t, 'GET', '/audit');
    expect(status).toBe(200);
    const seqs = body.items.map((r: { seq: number }) => r.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
    expect(body.items.at(-1)).toMatchObject({ seq: 1, action: 'genesis', prevHash: '0'.repeat(64) });
    expect(body.items[0]).toMatchObject({ action: 'allowlist_add', actor: 'operator:ana', hash: expect.stringMatching(/^[0-9a-f]{64}$/) });

    const adds = (await internal(t, 'GET', '/audit?action=allowlist_add&actor=operator:ana')).body.items;
    expect(adds).toHaveLength(3);

    const first = (await internal(t, 'GET', '/audit?limit=2')).body;
    expect(first.items).toHaveLength(2);
    expect(first.nextBefore).toBe(first.items[1].seq);
    expect((await internal(t, 'GET', `/audit?limit=2&before=${first.nextBefore}`)).body.items[0].seq).toBeLessThan(first.nextBefore);
    expect((await internal(t, 'GET', '/audit?limit=0')).status).toBe(400);
  });

  it('verifies an intact chain and records who asked and why', async () => {
    const res = await internal(t, 'POST', '/audit/verify', { body: intent });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, failures: [] });
    expect(res.body.records).toBeGreaterThanOrEqual(4);

    const [record] = (await internal(t, 'GET', '/audit?action=audit_verified')).body.items;
    expect(record).toMatchObject({ actor: 'operator:ana', content: { operator: 'ana', reason: 'weekly check', ok: true } });
  });

  it('requires an operator and a reason to verify', async () => {
    expect((await internal(t, 'POST', '/audit/verify', { body: { operator: 'ana' } })).status).toBe(400);
    expect((await internal(t, 'POST', '/audit/verify')).status).toBe(400);
  });

  it('CON-05: with a record altered by hand, the verification fails and says which one', async () => {
    await tamper(`UPDATE engine.audit_log SET content = '{"ip":"203.0.113.250"}' WHERE seq = 3`);
    const res = await internal(t, 'POST', '/audit/verify', { body: intent });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.failures[0]).toMatchObject({ kind: 'bad_hash', seq: 3 });

    // The failed check is itself on record, after the damage.
    const [record] = (await internal(t, 'GET', '/audit?action=audit_verified')).body.items;
    expect(record.content).toMatchObject({ ok: false, failures: [expect.objectContaining({ seq: 3 })] });
  });

  it('answers 409 while another verification is running', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => internal(t, 'POST', '/audit/verify', { body: intent })));
    const statuses = results.map((r) => r.status);
    expect(statuses.every((s) => s === 200 || s === 409)).toBe(true);
    expect(statuses).toContain(200);
  });
});
