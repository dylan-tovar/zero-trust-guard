import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { IncidentRepository } from '../src/adapters/postgres/incident.repository.js';
import { SessionRepository } from '../src/adapters/postgres/session.repository.js';
import { DatabaseService } from '../src/database/database.service.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { createTestDatabase, type TestDatabase } from './support/test-database.js';

describe('PostgreSQL repositories (integration)', () => {
  let testDb: TestDatabase;
  let db: DatabaseService;
  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = new DatabaseService(testDb.pool);
  });
  afterAll(() => testDb.drop());

  describe('policies', () => {
    it('creates version 1 from the defaults once, even when two engines start together', async () => {
      const repo = new PolicyRepository(db);
      const [a, b] = await Promise.all([repo.active(), repo.active()]);
      expect([a.version, b.version]).toEqual([1, 1]);
      expect(a).toMatchObject({ ...DEFAULT_POLICY, author: 'system' });
      const { rows } = await testDb.pool.query('SELECT count(*)::int AS n FROM engine.policies');
      expect(rows[0].n).toBe(1);
    });

    it('publishes a new version that becomes the active one, and refuses an invalid one', async () => {
      const repo = new PolicyRepository(db);
      const next = await repo.publish(
        { ...DEFAULT_POLICY, thresholds: { ...DEFAULT_POLICY.thresholds, blockBelow: 25 } },
        'dylan',
      );
      expect(next.version).toBeGreaterThan(1);
      expect((await repo.active()).thresholds.blockBelow).toBe(25);
      await expect(repo.publish({ ...DEFAULT_POLICY, allowlist: { ips: [''] } }, 'dylan')).rejects.toThrow(/invalid policy/);
    });

    it('is append-only: a stored policy cannot be edited or deleted', async () => {
      await expect(testDb.pool.query("UPDATE engine.policies SET author = 'x'")).rejects.toThrow(/append-only/);
      await expect(testDb.pool.query('DELETE FROM engine.policies')).rejects.toThrow(/append-only/);
      await expect(testDb.pool.query('TRUNCATE engine.policies CASCADE')).rejects.toThrow(/append-only/);
    });
  });

  describe('sessions', () => {
    it('revokes once and keeps the first time and reason', async () => {
      const repo = new SessionRepository(db);
      const first = new Date('2026-12-05T15:00:00Z');
      expect(await repo.revoke('s_1', 'score_below_threshold', first)).toBe(true);
      expect(await repo.revoke('s_1', 'later reason', new Date())).toBe(false);
      expect(await repo.find('s_1')).toMatchObject({ status: 'revoked', revokedAt: first, revokeReason: 'score_below_threshold' });
    });

    it('revokes a session it had already seen', async () => {
      const repo = new SessionRepository(db);
      await repo.ensure('s_2');
      expect((await repo.find('s_2'))?.status).toBe('active');
      expect(await repo.revoke('s_2', 'replay', new Date())).toBe(true);
      expect((await repo.find('s_2'))?.status).toBe('revoked');
    });

    it('never restores a revoked session, not even with a direct update', async () => {
      await new SessionRepository(db).revoke('s_3', 'replay', new Date());
      await expect(
        testDb.pool.query("UPDATE engine.sessions SET status = 'active', revoked_at = NULL WHERE sid = 's_3'"),
      ).rejects.toThrow(/cannot be restored/);
    });
  });

  describe('incidents', () => {
    it('stores the rules that took points and returns them in order', async () => {
      const policy = await new PolicyRepository(db).active();
      const repo = new IncidentRepository(db);
      const rules = [{ rule: 'replay' as const, points: 50, at: '2026-12-05T15:00:01.000Z', detail: { eventId: 'e_1' } }];
      await repo.insert({ sid: 's_9', ip: '203.0.113.7', score: 50, rules, action: 'penalize', policyVersion: policy.version });
      await repo.insert({ sid: 's_9', score: 10, rules, action: 'block_session', policyVersion: policy.version });
      const found = await repo.forSession('s_9');
      expect(found.map((i) => [i.action, i.score])).toEqual([['penalize', 50], ['block_session', 10]]);
      expect(found[0]).toMatchObject({ ip: '203.0.113.7', rules });
    });

    it('refuses a score outside 0-100', async () => {
      await expect(
        new IncidentRepository(db).insert({ sid: 's', score: 101, rules: [], action: 'penalize', policyVersion: 1 }),
      ).rejects.toThrow();
    });
  });
});
