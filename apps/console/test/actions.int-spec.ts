import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RULE_NAMES } from '../src/server/engine/types.ts';
import { createTestDatabase, type TestDatabase } from './support/test-database.ts';

// What the actions get from Next: a cookie jar they can read, a redirect that throws, and a cache they may refresh.
const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), cache: <T>(fn: T) => fn }));

const KEY = 'ztg-test-console-key-0123456789abcdef';
const PASSWORD = 'a-long-enough-password';

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  body: Record<string, unknown> | undefined;
}

const policy = {
  version: 4,
  author: 'engine',
  reason: null,
  createdAt: '2026-12-07T00:00:00Z',
  rules: Object.fromEntries(RULE_NAMES.map((n) => [n, { enabled: true, points: 10, threshold: 2, windowSeconds: 60 }])),
  thresholds: { blockBelow: 20, revocationBlockSeconds: 604800, scoreTtlSeconds: 604800, recoveryPoints: 5, recoveryIntervalSeconds: 60, ipBlockSessions: 3, ipBlockMinShare: 50, ipBlockMaxAccounts: 20, ipBlockWindowSeconds: 3600, ipBlockSeconds: 3600, userBlockSessions: 3, userBlockWindowSeconds: 86400, userRestrictedScore: 50, userRestrictedSeconds: 86400, dedupeTtlSeconds: 3600, loginSprayAccounts: 10, loginSprayWindowSeconds: 60, loginStuffingIps: 10, loginStuffingWindowSeconds: 60 },
  allowlist: { ips: ['10.0.0.9'] },
};

describe('console actions (integration)', () => {
  let db: TestDatabase;
  let engineServer: Server;
  let seen: Seen[];
  let respond: (req: IncomingMessage, body: Record<string, unknown> | undefined) => { status: number; body: unknown };
  let actions: typeof import('../src/app/(console)/actions.ts');
  let service: typeof import('../src/server/auth/service.ts');
  let cookieName: string;
  let csrf: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    engineServer = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
        seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
        const answer = respond(req, body);
        // Status 0 stands for an engine that drops the connection.
        if (answer.status === 0) return void req.socket.destroy();
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer.body));
      });
    });
    await new Promise<void>((r) => engineServer.listen(0, '127.0.0.1', r));
    vi.stubEnv('DATABASE_URL', db.url);
    vi.stubEnv('ENGINE_URL', `http://127.0.0.1:${(engineServer.address() as AddressInfo).port}`);
    vi.stubEnv('CONSOLE_KEY', KEY);
    service = await import('../src/server/auth/service.ts');
    actions = await import('../src/app/(console)/actions.ts');
    cookieName = (await import('../src/server/auth/cookie.ts')).sessionCookieName();
    await service.saveOperator(db.pool, 'ana', PASSWORD);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    engineServer.close();
    await (await import('../src/server/db.ts')).pool().end();
    await db.drop();
  });
  beforeEach(async () => {
    seen = [];
    jar.clear();
    respond = () => ({ status: 200, body: { released: true } });
    const result = await service.login(db.pool, { idleMinutes: 30, maxHours: 8 }, { username: 'ana', password: PASSWORD, ip: '10.1.1.1', userAgent: 'vitest' });
    if (!result.ok) throw new Error('sign-in failed');
    jar.set(cookieName, result.token);
    csrf = (await service.resolveSession(db.pool, { idleMinutes: 30, maxHours: 8 }, result.token))!.csrfToken;
    await db.pool.query('DELETE FROM console.login_attempts');
  });

  const form = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(entries)) data.set(k, v);
    return data;
  };
  const unblock = (extra: Record<string, string> = {}) => actions.unblockAction({}, form({ csrf, kind: 'ip', value: '10.0.0.5', reason: 'false positive', ...extra }));

  describe('who may act', () => {
    it('without a session cookie, redirects to sign-in and never calls the engine', async () => {
      jar.clear();
      await expect(unblock()).rejects.toThrow('NEXT_REDIRECT /login');
      expect(seen).toEqual([]);
    });

    it('with a cookie nobody issued, or one that expired, redirects too', async () => {
      jar.set(cookieName, 'made-up-token');
      await expect(unblock()).rejects.toThrow('NEXT_REDIRECT /login');
      const real = (await service.login(db.pool, { idleMinutes: 30, maxHours: 8 }, { username: 'ana', password: PASSWORD, ip: '10.1.1.2', userAgent: 'x' })) as { token: string };
      jar.set(cookieName, real.token);
      await db.pool.query("UPDATE console.sessions SET last_seen_at = now() - interval '31 minutes' WHERE operator_id = (SELECT id FROM console.operators LIMIT 1)");
      await expect(unblock()).rejects.toThrow('NEXT_REDIRECT /login');
      expect(seen).toEqual([]);
    });

    it('refuses a form without the session’s CSRF token, or with another one, and does not call the engine', async () => {
      for (const bad of [{ csrf: '' }, { csrf: 'x'.repeat(43) }, { csrf: csrf.slice(1) }]) {
        expect(await unblock(bad)).toEqual({ error: 'This form is out of date. Reload the page and try again.' });
      }
      const noField = form({ kind: 'ip', value: '10.0.0.5', reason: 'x' });
      expect(await actions.unblockAction({}, noField)).toMatchObject({ error: expect.stringContaining('out of date') });
      expect(seen).toEqual([]);
    });

    it('refuses the CSRF token of another operator’s session', async () => {
      await service.saveOperator(db.pool, 'luis', PASSWORD);
      const other = await service.login(db.pool, { idleMinutes: 30, maxHours: 8 }, { username: 'luis', password: PASSWORD, ip: '10.1.1.3', userAgent: 'x' });
      if (!other.ok) throw new Error('sign-in failed');
      const theirs = (await service.resolveSession(db.pool, { idleMinutes: 30, maxHours: 8 }, other.token))!.csrfToken;
      expect(await unblock({ csrf: theirs })).toMatchObject({ error: expect.stringContaining('out of date') });
      expect(seen).toEqual([]);
    });
  });

  describe('what reaches the engine', () => {
    it('is the operator of the session, whatever the form says, with the console key and the reason', async () => {
      const result = await unblock({ operator: 'mallory', actor: 'operator:mallory' });
      expect(result.message).toMatch(/unblocked/i);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ method: 'DELETE', url: '/internal/blocks/ip/10.0.0.5', auth: `Bearer ${KEY}`, body: { operator: 'ana', reason: 'false positive' } });
      expect(JSON.stringify(seen[0]!.body)).not.toContain('mallory');
    });

    it('needs a reason, and sends nothing without one', async () => {
      for (const reason of ['', '   ']) expect(await unblock({ reason })).toMatchObject({ error: expect.stringContaining('reason') });
      expect(await unblock({ reason: 'x'.repeat(501) })).toMatchObject({ error: expect.stringContaining('too long') });
      expect(seen).toEqual([]);
    });

    it('refuses an invalid target before asking the engine', async () => {
      expect(await unblock({ kind: 'everything' })).toMatchObject({ error: expect.any(String) });
      expect(await unblock({ value: '' })).toMatchObject({ error: expect.any(String) });
      expect(seen).toEqual([]);
    });

    it('lifts a user restriction, but never creates one', async () => {
      expect((await unblock({ kind: 'user', value: 'José Pérez/admin' })).message).toMatch(/restriction lifted/i);
      expect(seen[0]).toMatchObject({ method: 'DELETE', url: '/internal/blocks/user/Jos%C3%A9%20P%C3%A9rez%2Fadmin' });
      expect(await actions.blockAction({}, form({ csrf, kind: 'user', value: 'alice', reason: 'x' }))).toMatchObject({ error: expect.any(String) });
      expect(seen).toHaveLength(1);
    });

    it('blocks by hand with the duration in seconds', async () => {
      respond = () => ({ status: 201, body: {} });
      await actions.blockAction({}, form({ csrf, kind: 'ip', value: '10.0.0.5', ttlHours: '2', reason: 'scanning' }));
      expect(seen[0]).toMatchObject({ method: 'POST', url: '/internal/blocks', body: { kind: 'ip', value: '10.0.0.5', ttlSeconds: 7200, operator: 'ana', reason: 'scanning' } });
      expect(await actions.blockAction({}, form({ csrf, kind: 'ip', value: '10.0.0.5', ttlHours: '9999', reason: 'x' }))).toMatchObject({ error: expect.stringContaining('720') });
    });

    it('trusts and untrusts addresses', async () => {
      respond = () => ({ status: 201, body: { version: 5, ips: [] } });
      await actions.allowAction({}, form({ csrf, ip: '10.0.0.7', reason: 'office' }));
      await actions.disallowAction({}, form({ csrf, ip: '10.0.0.7', reason: 'moved' }));
      expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /internal/allowlist', 'DELETE /internal/allowlist/10.0.0.7']);
      expect(await actions.allowAction({}, form({ csrf, ip: 'not-an-ip', reason: 'x' }))).toMatchObject({ error: expect.stringContaining('IP') });
      expect(seen).toHaveLength(2);
    });
  });

  describe('when the engine says no', () => {
    it('shows its refusal in plain words, never its raw answer', async () => {
      respond = () => ({ status: 409, body: { message: 'already blocked' } });
      expect(await unblock()).toEqual({ error: expect.stringContaining('already blocked') });
      respond = () => ({ status: 401, body: { message: `bad key ${KEY}` } });
      const refused = await unblock();
      expect(refused.error).toContain('CONSOLE_KEY');
      expect(JSON.stringify(refused)).not.toContain(KEY);
      respond = () => ({ status: 500, body: { stack: 'at /app/secret.js' } });
      expect(JSON.stringify(await unblock())).not.toContain('secret.js');
    });

    it('says the engine is unavailable when it drops the connection, without the network error', async () => {
      respond = () => ({ status: 0, body: null });
      const result = await unblock();
      expect(result.error).toMatch(/did not answer/);
      expect(result.error).not.toMatch(/ECONNRESET|socket|127\.0\.0\.1/);
    });
  });

  describe('policies', () => {
    const settings = () => {
      const entries: Record<string, string> = {};
      for (const n of RULE_NAMES) {
        entries[`rules.${n}.enabled`] = 'on';
        entries[`rules.${n}.points`] = '10';
        entries[`rules.${n}.threshold`] = '2';
        entries[`rules.${n}.windowSeconds`] = '60';
      }
      for (const [k, v] of Object.entries(policy.thresholds)) entries[`thresholds.${k}`] = String(v);
      return entries;
    };
    const publish = (overrides: Record<string, string> = {}, baseVersion = '4') =>
      actions.publishPolicyAction({}, form({ csrf, baseVersion, reason: 'calibrating', ...settings(), ...overrides }));

    beforeEach(() => {
      respond = (req) => (req.method === 'GET' ? { status: 200, body: { items: [policy] } } : { status: 201, body: { ...policy, version: 5 } });
    });

    it('publishes what changed on top of the version the operator was editing, keeping its allowlist', async () => {
      const result = await publish({ 'rules.replay.points': '70' });
      expect(result.message).toMatch(/Version 5 published/);
      const post = seen.find((s) => s.method === 'POST')!;
      expect(post.url).toBe('/internal/policies');
      expect(post.body).toMatchObject({ baseVersion: 4, operator: 'ana', reason: 'calibrating', allowlist: { ips: ['10.0.0.9'] }, rules: { replay: { points: 70 } } });
    });

    it('does not publish a version that changes nothing', async () => {
      expect(await publish()).toMatchObject({ error: expect.stringContaining('Nothing changed') });
      expect(seen.some((s) => s.method === 'POST')).toBe(false);
    });

    it('tells the operator when another version was published meanwhile, without sending theirs', async () => {
      expect(await publish({ 'rules.replay.points': '70' }, '3')).toMatchObject({ error: expect.stringContaining('version 4') });
      expect(seen.some((s) => s.method === 'POST')).toBe(false);
    });

    it('relays the engine’s race answer and its list of problems', async () => {
      respond = (req) =>
        req.method === 'GET' ? { status: 200, body: { items: [policy] } } : { status: 409, body: { error: 'stale_policy', activeVersion: 6 } };
      expect(await publish({ 'rules.replay.points': '70' })).toMatchObject({ error: expect.stringContaining('version 6') });
      respond = (req) =>
        req.method === 'GET' ? { status: 200, body: { items: [policy] } } : { status: 400, body: { error: 'invalid_policy', problems: ['rules.replay.points must be at most 100'] } };
      expect(await publish({ 'rules.replay.points': '700' })).toMatchObject({ error: expect.stringContaining('must be at most 100') });
    });

    it('refuses a non-numeric setting before asking the engine to publish', async () => {
      expect(await publish({ 'thresholds.blockBelow': 'abc' })).toMatchObject({ error: expect.stringContaining('whole number') });
      expect(seen.some((s) => s.method === 'POST')).toBe(false);
    });
  });

  it('verifies the chain with the operator and reason, and returns the engine’s report', async () => {
    const report = { ok: false, records: 12, anchors: 2, failures: [{ kind: 'bad_hash', seq: 7, message: 'record 7 does not match its hash' }] };
    respond = () => ({ status: 200, body: report });
    const result = await actions.verifyAuditAction({}, form({ csrf, reason: 'weekly check' }));
    expect(result).toEqual({ report, message: 'The chain is broken.' });
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/internal/audit/verify', body: { operator: 'ana', reason: 'weekly check' } });
  });
});
