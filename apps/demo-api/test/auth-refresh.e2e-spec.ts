import { decodeJwt } from 'jose';
import { DEMO_PASSWORD, json, ORIGIN, bootTestApp, type TestApp } from './support/test-app.js';

interface Tokens { access_token: string; refresh_token: string }
type Client = Awaited<ReturnType<TestApp['newClient']>>;

describe('API-03: POST /auth/refresh', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  const login = async (client: Client, email = 'user02@demo.test') =>
    (await (await client.fetch(`${ORIGIN}/auth/login`, json({ email, password: DEMO_PASSWORD }))).json()) as Tokens;
  const refresh = (client: Client, refreshToken: string) => client.fetch(`${ORIGIN}/auth/refresh`, json({ refresh_token: refreshToken }));
  const familyRows = async (accessToken: string) =>
    (await t.db.pool.query('SELECT used_at, revoked_at FROM demo.refresh_tokens WHERE family_id = $1 ORDER BY created_at', [decodeJwt(accessToken).sid])).rows;

  it('rotates: same session and key, a new access token and a new refresh token', async () => {
    const client = await t.newClient();
    const first = await login(client);
    const res = await refresh(client, first.refresh_token);
    expect(res.status).toBe(200);
    const second = (await res.json()) as Tokens;

    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(second.access_token).not.toBe(first.access_token);
    const before = decodeJwt(first.access_token);
    const after = decodeJwt(second.access_token);
    expect(after).toMatchObject({ sub: before.sub, sid: before.sid, cnf: { jkt: client.jkt } });
  });

  it('the previous refresh token stops working, and using it revokes the whole session', async () => {
    const client = await t.newClient();
    const first = await login(client);
    const second = (await (await refresh(client, first.refresh_token)).json()) as Tokens;

    const reuse = await refresh(client, first.refresh_token);
    expect(reuse.status).toBe(401);
    expect(await reuse.json()).toEqual({ error: 'unauthorized', reason: 'refresh_reuse' });

    // The newer token belongs to the same session, so it is gone too.
    const afterwards = await refresh(client, second.refresh_token);
    expect(afterwards.status).toBe(401);
    expect(await afterwards.json()).toEqual({ error: 'unauthorized', reason: 'invalid_refresh' });
    expect((await familyRows(first.access_token)).every((r) => r.revoked_at !== null)).toBe(true);
  });

  it('from another key it fails and consumes nothing, so the owner keeps working', async () => {
    const owner = await t.newClient();
    const thief = await t.newClient();
    const tokens = await login(owner);

    const stolen = await refresh(thief, tokens.refresh_token);
    expect(stolen.status).toBe(401);
    expect(await stolen.json()).toEqual({ error: 'unauthorized', reason: 'dpop_mismatch' });

    expect((await refresh(owner, tokens.refresh_token)).status).toBe(200);
  });

  it('an old token presented without the key neither revokes nor consumes anything', async () => {
    const owner = await t.newClient();
    const thief = await t.newClient();
    const first = await login(owner);
    const second = (await (await refresh(owner, first.refresh_token)).json()) as Tokens;

    const attempt = await refresh(thief, first.refresh_token);
    expect(attempt.status).toBe(401);
    expect(await attempt.json()).toEqual({ error: 'unauthorized', reason: 'dpop_mismatch' });
    expect((await refresh(owner, second.refresh_token)).status).toBe(200);
  });

  it('a reuse racing a legitimate rotation always ends with the whole session revoked', async () => {
    for (let round = 0; round < 8; round++) {
      const client = await t.newClient();
      const first = await login(client);
      const second = (await (await refresh(client, first.refresh_token)).json()) as Tokens;
      // Replay the old token while the owner rotates the current one.
      await Promise.all([refresh(client, first.refresh_token), refresh(client, second.refresh_token)]);
      const rows = await familyRows(first.access_token);
      expect(rows.every((r) => r.revoked_at !== null)).toBe(true);
    }
  });

  it('two simultaneous refreshes with one token: one wins, the session is revoked', async () => {
    const client = await t.newClient();
    const tokens = await login(client);
    const [a, b] = await Promise.all([refresh(client, tokens.refresh_token), refresh(client, tokens.refresh_token)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 401]);
    const winner = (await (a.status === 200 ? a : b).json()) as Tokens;
    expect((await refresh(client, winner.refresh_token)).status).toBe(401);
  });

  it('without a proof, with an unknown token, or expired, it fails', async () => {
    const client = await t.newClient();
    const tokens = await login(client);

    const noProof = await fetch(`${t.baseUrl}/auth/refresh`, json({ refresh_token: tokens.refresh_token }));
    expect(noProof.status).toBe(401);
    expect(await noProof.json()).toEqual({ error: 'unauthorized', reason: 'invalid_dpop' });

    const unknown = await refresh(client, 'x'.repeat(43));
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({ error: 'unauthorized', reason: 'invalid_refresh' });

    await t.db.pool.query(`UPDATE demo.refresh_tokens SET expires_at = now() - interval '1 second' WHERE family_id = $1`, [decodeJwt(tokens.access_token).sid]);
    const expired = await refresh(client, tokens.refresh_token);
    expect(expired.status).toBe(401);
    expect(await expired.json()).toEqual({ error: 'unauthorized', reason: 'invalid_refresh' });
  });

  it('a proof for the login URL cannot be replayed against /auth/refresh', async () => {
    const client = await t.newClient();
    const tokens = await login(client);
    const proof = await client.createProof('POST', `${ORIGIN}/auth/login`);
    const res = await fetch(`${t.baseUrl}/auth/refresh`, {
      ...json({ refresh_token: tokens.refresh_token }),
      headers: { 'content-type': 'application/json', dpop: proof },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized', reason: 'invalid_dpop' });
  });
});
