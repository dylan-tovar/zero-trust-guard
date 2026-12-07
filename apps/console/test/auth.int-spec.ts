import { login, logout, resolveSession, saveOperator, csrfValid, LOCK_WINDOW_MINUTES, MAX_FAILURES_PER_IP, MAX_FAILURES_PER_USERNAME, normalizeUsername } from '../src/server/auth/service.ts';
import { sha256Hex } from '../src/server/security/tokens.ts';
import { createTestDatabase, type TestDatabase } from './support/test-database.ts';

const settings = { idleMinutes: 30, maxHours: 8 };
const PASSWORD = 'a-long-enough-password';
const who = { ip: '10.0.0.5', userAgent: 'vitest' };

describe('operators, sessions and sign-in (integration)', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
    await saveOperator(db.pool, 'ana', PASSWORD);
    await saveOperator(db.pool, 'luis', PASSWORD);
  });
  afterAll(() => db.drop());
  afterEach(async () => {
    await db.pool.query('DELETE FROM console.login_attempts');
  });

  const signIn = (username: string, password = PASSWORD, ip = who.ip) => login(db.pool, settings, { username, password, ip, userAgent: who.userAgent });
  const ok = async (username: string) => {
    const result = await signIn(username);
    if (!result.ok) throw new Error('sign-in failed');
    return result.token;
  };

  describe('operators', () => {
    it('are stored with a hash, never the password, and usernames are case-insensitive', async () => {
      const { rows } = await db.pool.query("SELECT password_hash FROM console.operators WHERE username = 'ana'");
      expect(rows[0].password_hash).toMatch(/^scrypt\$/);
      expect(rows[0].password_hash).not.toContain(PASSWORD);
      expect((await signIn('  ANA ')).ok).toBe(true);
    });

    it('refuses a short password, a bad username and a duplicate', async () => {
      await expect(saveOperator(db.pool, 'new.one', 'short')).rejects.toThrow(/at least 12/);
      await expect(saveOperator(db.pool, 'Bad Name', PASSWORD)).rejects.toThrow(/username/);
      await expect(saveOperator(db.pool, 'ana', PASSWORD)).rejects.toThrow(/already exists/);
      await expect(saveOperator(db.pool, 'ghost', PASSWORD, { reset: true })).rejects.toThrow(/no operator/);
    });

    it('normalizes usernames in one place', () => {
      expect(normalizeUsername(' Ana ')).toBe('ana');
      for (const bad of ['', 'ab', 'a b', "a'b", 'x'.repeat(33), 'ana\u0000']) expect(normalizeUsername(bad)).toBeNull();
    });
  });

  describe('sign-in', () => {
    it('opens a session whose token is long, and stores only its hash', async () => {
      const result = await signIn('ana');
      if (!result.ok) throw new Error('sign-in failed');
      expect(result.token).toHaveLength(43);
      const { rows } = await db.pool.query('SELECT token_hash, csrf_token FROM console.sessions WHERE token_hash = $1', [sha256Hex(result.token)]);
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(result.token);
      expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now() + 7.9 * 3600_000);
      expect(result.expiresAt.getTime()).toBeLessThan(Date.now() + 8.1 * 3600_000);
    });

    it('gives a wrong password, an unknown username and a malformed one the same answer', async () => {
      const answers = await Promise.all([signIn('ana', 'wrong-password-123'), signIn('nobody', PASSWORD), signIn('a b', PASSWORD), signIn('', PASSWORD)]);
      expect(answers).toEqual(Array(4).fill({ ok: false, reason: 'invalid' }));
    });

    it('refuses a deactivated operator, even with the right password', async () => {
      await saveOperator(db.pool, 'off.duty', PASSWORD);
      await db.pool.query("UPDATE console.operators SET active = false WHERE username = 'off.duty'");
      expect(await signIn('off.duty')).toEqual({ ok: false, reason: 'invalid' });
    });

    it(`locks a username after ${MAX_FAILURES_PER_USERNAME} failures, even for the right password, and says so the same way for a username that does not exist`, async () => {
      for (let i = 0; i < MAX_FAILURES_PER_USERNAME; i += 1) expect(await signIn('luis', 'wrong-password-123', `10.1.0.${i}`)).toEqual({ ok: false, reason: 'invalid' });
      expect(await signIn('luis', PASSWORD, '10.1.0.99')).toEqual({ ok: false, reason: 'locked' });
      for (let i = 0; i < MAX_FAILURES_PER_USERNAME; i += 1) await signIn('nobody', PASSWORD, `10.2.0.${i}`);
      expect(await signIn('nobody', PASSWORD, '10.2.0.99')).toEqual({ ok: false, reason: 'locked' });
    });

    it('lets the operator back in once the window has passed, and a success starts a clean slate', async () => {
      for (let i = 0; i < MAX_FAILURES_PER_USERNAME; i += 1) await signIn('luis', 'wrong-password-123');
      expect(await signIn('luis')).toEqual({ ok: false, reason: 'locked' });
      await db.pool.query(`UPDATE console.login_attempts SET at = at - make_interval(mins => ${LOCK_WINDOW_MINUTES + 1})`);
      expect((await signIn('luis')).ok).toBe(true);
      for (let i = 0; i < MAX_FAILURES_PER_USERNAME - 1; i += 1) await signIn('luis', 'wrong-password-123');
      expect((await signIn('luis')).ok).toBe(true);
    });

    it(`locks an address after ${MAX_FAILURES_PER_IP} failures, whatever usernames it tries`, async () => {
      for (let i = 0; i < MAX_FAILURES_PER_IP; i += 1) await signIn(`guess${i}`, 'x'.repeat(12), '203.0.113.9');
      expect(await signIn('ana', PASSWORD, '203.0.113.9')).toEqual({ ok: false, reason: 'locked' });
      expect((await signIn('ana', PASSWORD, '203.0.113.10')).ok).toBe(true);
    });

    it('records the attempts, truncating what an attacker sends', async () => {
      await signIn('x'.repeat(500), 'x'.repeat(12), 'i'.repeat(500));
      const { rows } = await db.pool.query('SELECT username, ip FROM console.login_attempts');
      expect(rows[0].username).toHaveLength(64);
      expect(rows[0].ip).toHaveLength(64);
    });
  });

  describe('sessions', () => {
    it('resolve to the operator and a CSRF token, and end on logout', async () => {
      const token = await ok('ana');
      const session = await resolveSession(db.pool, settings, token);
      expect(session).toMatchObject({ username: 'ana', csrfToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
      await logout(db.pool, token);
      expect(await resolveSession(db.pool, settings, token)).toBeNull();
    });

    it('do not resolve for nothing, for junk or for a token that was never issued', async () => {
      for (const token of [undefined, '', 'x', 'x'.repeat(500), "'; DROP TABLE console.sessions;--"]) expect(await resolveSession(db.pool, settings, token)).toBeNull();
    });

    it('end after the idle time, and activity moves it forward', async () => {
      const token = await ok('ana');
      await db.pool.query("UPDATE console.sessions SET last_seen_at = now() - interval '29 minutes' WHERE token_hash = $1", [sha256Hex(token)]);
      expect(await resolveSession(db.pool, settings, token)).not.toBeNull();
      const { rows } = await db.pool.query('SELECT now() - last_seen_at AS age FROM console.sessions WHERE token_hash = $1', [sha256Hex(token)]);
      expect(rows[0].age.minutes ?? 0).toBeLessThan(1); // renewed by the lookup above
      await db.pool.query("UPDATE console.sessions SET last_seen_at = now() - interval '31 minutes' WHERE token_hash = $1", [sha256Hex(token)]);
      expect(await resolveSession(db.pool, settings, token)).toBeNull();
    });

    it('end at their absolute time, however active', async () => {
      const token = await ok('ana');
      await db.pool.query("UPDATE console.sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [sha256Hex(token)]);
      expect(await resolveSession(db.pool, settings, token)).toBeNull();
    });

    it('stop working when their operator is deactivated, and when the password is reset', async () => {
      await saveOperator(db.pool, 'temp.op', PASSWORD);
      const token = await ok('temp.op');
      expect(await resolveSession(db.pool, settings, token)).not.toBeNull();
      await db.pool.query("UPDATE console.operators SET active = false WHERE username = 'temp.op'");
      expect(await resolveSession(db.pool, settings, token)).toBeNull();
      await db.pool.query("UPDATE console.operators SET active = true WHERE username = 'temp.op'");

      const again = await ok('temp.op');
      await saveOperator(db.pool, 'temp.op', 'another-long-password', { reset: true });
      expect(await resolveSession(db.pool, settings, again)).toBeNull();
      expect((await signIn('temp.op', 'another-long-password')).ok).toBe(true);
      expect((await signIn('temp.op', PASSWORD)).ok).toBe(false);
    });

    it('are separate for each sign-in, each with its own CSRF token', async () => {
      const [a, b] = await Promise.all([ok('ana'), ok('ana')]);
      expect(a).not.toBe(b);
      const [sa, sb] = [await resolveSession(db.pool, settings, a), await resolveSession(db.pool, settings, b)];
      expect(sa!.csrfToken).not.toBe(sb!.csrfToken);
    });

    it('accept only their own CSRF token', async () => {
      const [a, b] = [await resolveSession(db.pool, settings, await ok('ana')), await resolveSession(db.pool, settings, await ok('luis'))];
      expect(csrfValid(a!, a!.csrfToken)).toBe(true);
      for (const bad of [b!.csrfToken, '', undefined, null, 42, a!.csrfToken + 'x', a!.csrfToken.slice(1)]) expect(csrfValid(a!, bad)).toBe(false);
    });
  });
});
