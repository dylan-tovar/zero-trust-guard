import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { AnchorUnreadableError, FileAuditAnchor } from '../src/audit/audit-anchor.js';
import { AuditAnchorService } from '../src/audit/audit-anchor.service.js';
import { AuditLogRepository } from '../src/audit/audit-log.repository.js';
import { AuditTrail } from '../src/audit/audit-trail.js';
import { AuditVerifier } from '../src/audit/audit-verifier.js';
import { DatabaseService } from '../src/database/database.service.js';
import { computeHash } from '../src/domain/audit-chain.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

describe('audit chain (integration)', () => {
  let t: TestEngine;
  let trail: AuditTrail;
  let verifier: AuditVerifier;
  let anchorService: AuditAnchorService;
  let db: DatabaseService;
  beforeAll(async () => {
    t = await bootTestEngine({ AUDIT_ANCHOR_INTERVAL_SECONDS: '3600' });
    trail = t.app.get(AuditTrail, { strict: false });
    verifier = t.app.get(AuditVerifier, { strict: false });
    anchorService = t.app.get(AuditAnchorService, { strict: false });
    db = t.app.get(DatabaseService, { strict: false });
  });
  afterAll(() => t.close());

  const add = (action: string, content: unknown = {}) => db.transaction((tx) => trail.record(tx, { actor: 'engine', action, content }));
  const tamper = async (sql: string, params: unknown[] = []) => {
    // Only the table owner can do this, and it is exactly what the anchor exists to catch.
    await t.db.pool.query('ALTER TABLE engine.audit_log DISABLE TRIGGER USER');
    try {
      await t.db.pool.query(sql, params);
    } finally {
      await t.db.pool.query('ALTER TABLE engine.audit_log ENABLE TRIGGER USER');
    }
  };

  it('starts the chain with one genesis record, and a second start adds nothing', async () => {
    const rows = (await t.db.pool.query('SELECT seq, action, prev_hash FROM engine.audit_log ORDER BY seq')).rows;
    expect(rows).toEqual([{ seq: '1', action: 'genesis', prev_hash: '0'.repeat(64) }]);
    await trail.ensureGenesis({});
    expect((await t.db.pool.query('SELECT count(*)::int AS n FROM engine.audit_log')).rows[0].n).toBe(1);
  });

  it('writes records one by one, in order and without gaps, even when many writers race', async () => {
    await Promise.all(Array.from({ length: 40 }, (_, i) => add('penalize', { i })));
    const { rows } = await t.db.pool.query('SELECT seq FROM engine.audit_log ORDER BY seq');
    expect(rows.map((r) => Number(r.seq))).toEqual(Array.from({ length: 41 }, (_, i) => i + 1));
    expect(await verifier.verify()).toMatchObject({ ok: true, records: 41, failures: [] });
  });

  it('writes a record only if the change it audits commits', async () => {
    const before = (await t.app.get(AuditLogRepository, { strict: false }).latest())!.seq;
    await expect(
      db.transaction(async (tx) => {
        await trail.record(tx, { actor: 'engine', action: 'block_session', content: { sid: 'ghost' } });
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect((await t.app.get(AuditLogRepository, { strict: false }).latest())!.seq).toBe(before);
  });

  it('refuses to edit or delete a record through the normal path', async () => {
    await expect(t.db.pool.query("UPDATE engine.audit_log SET actor = 'x' WHERE seq = 2")).rejects.toThrow(/append-only/);
    await expect(t.db.pool.query('DELETE FROM engine.audit_log WHERE seq = 2')).rejects.toThrow(/append-only/);
  });

  it('copies the latest hash outside PostgreSQL, once per change', async () => {
    expect(await anchorService.publishIfChanged()).toBe(true);
    expect(await anchorService.publishIfChanged()).toBe(false); // nothing new
    await add('block_session', { sid: 's_1' });
    expect(await anchorService.publishIfChanged()).toBe(true);
    const entries = await new FileAuditAnchor(t.anchorFile).entries();
    const latest = (await t.app.get(AuditLogRepository, { strict: false }).latest())!;
    expect(entries.at(-1)).toMatchObject({ seq: latest.seq, hash: latest.hash });
  });

  describe('tampering', () => {
    beforeEach(async () => {
      // A clean chain for every test: five records, the last one copied outside the database.
      await t.db.pool.query('ALTER TABLE engine.audit_log DISABLE TRIGGER USER');
      await t.db.pool.query('TRUNCATE engine.audit_log');
      await t.db.pool.query('ALTER TABLE engine.audit_log ENABLE TRIGGER USER');
      await writeFile(t.anchorFile, '');
      await trail.ensureGenesis({ message: 'start' });
      for (let i = 0; i < 4; i += 1) await add('block_session', { sid: `s_${i}`, score: 5 });
      const last = (await t.app.get(AuditLogRepository, { strict: false }).latest())!;
      await new FileAuditAnchor(t.anchorFile).publish({ seq: last.seq, hash: last.hash, at: new Date().toISOString() });
      expect((await verifier.verify()).ok).toBe(true);
    });

    it('detects an altered record', async () => {
      await tamper(`UPDATE engine.audit_log SET content = '{"sid":"s_t","score":99}' WHERE seq = (SELECT max(seq) FROM engine.audit_log)`);
      const report = await verifier.verify();
      expect(report.ok).toBe(false);
      expect(report.failures.map((f) => f.kind)).toContain('bad_hash');
    });

    it('detects a deleted record', async () => {
      await tamper('DELETE FROM engine.audit_log WHERE seq = 3');
      expect((await verifier.verify()).failures.map((f) => f.kind)).toEqual(expect.arrayContaining(['gap', 'broken_link']));
    });

    it('detects records cut from the end, through the copy outside the database', async () => {
      await tamper('DELETE FROM engine.audit_log WHERE seq = (SELECT max(seq) FROM engine.audit_log)');
      expect((await verifier.verify()).failures.map((f) => f.kind)).toEqual(['anchor_ahead']);
    });

    it('detects a whole chain recomputed by someone who controls the database', async () => {
      // Rewrite record 3 and recompute every hash after it: the chain stays consistent with itself.
      const { rows } = await t.db.pool.query('SELECT * FROM engine.audit_log ORDER BY seq');
      let prev = rows[2].prev_hash as string;
      await t.db.pool.query('ALTER TABLE engine.audit_log DISABLE TRIGGER USER');
      for (const row of rows.slice(2)) {
        const content = row.seq === '3' ? { forged: true } : row.content;
        const hash = computeHash(prev, { seq: Number(row.seq), ts: (row.ts as Date).toISOString(), actor: row.actor, action: row.action, content });
        await t.db.pool.query('UPDATE engine.audit_log SET content = $1, prev_hash = $2, hash = $3 WHERE seq = $4', [JSON.stringify(content), prev, hash, row.seq]);
        prev = hash;
      }
      await t.db.pool.query('ALTER TABLE engine.audit_log ENABLE TRIGGER USER');
      const report = await verifier.verify();
      expect(report.failures.map((f) => f.kind)).toEqual(['anchor_mismatch']);
    });
  });

  describe('anchor file', () => {
    it('is empty when it does not exist, and ignores a last line cut short by a crash', async () => {
      const file = `${t.anchorFile}.x`;
      const anchor = new FileAuditAnchor(file);
      expect(await anchor.entries()).toEqual([]);
      await anchor.publish({ seq: 1, hash: 'a'.repeat(64), at: '2026-12-05T15:00:00.000Z' });
      await appendFile(file, '{"seq":2,"hash":"bbb');
      expect((await anchor.entries()).map((e) => e.seq)).toEqual([1]);
    });

    it('refuses a file that was damaged in the middle', async () => {
      const file = `${t.anchorFile}.y`;
      await writeFile(file, `{"seq":1,"hash":"${'a'.repeat(64)}","at":"x"}\nnot json\n{"seq":3,"hash":"${'c'.repeat(64)}","at":"x"}\n`);
      await expect(new FileAuditAnchor(file).entries()).rejects.toThrow(AnchorUnreadableError);
    });

    it('is written readable by its owner only', async () => {
      const file = `${t.anchorFile}.z`;
      await new FileAuditAnchor(file).publish({ seq: 1, hash: 'a'.repeat(64), at: 'x' });
      const { mode } = await (await import('node:fs/promises')).stat(file);
      expect(mode & 0o077).toBe(0);
      expect(await readFile(file, 'utf8')).toContain('"seq":1');
    });
  });
});
