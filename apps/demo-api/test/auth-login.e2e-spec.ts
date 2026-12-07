import { decodeJwt } from 'jose';
import { createHash } from 'node:crypto';
import { DEMO_PASSWORD, json, ORIGIN, bootTestApp, type TestApp } from './support/test-app.js';

describe('API-01: POST /auth/login', () => {
  let t: TestApp;
  const login = (body: unknown, client: Awaited<ReturnType<TestApp['newClient']>>) => client.fetch(`${ORIGIN}/auth/login`, json(body));
  const creds = { email: 'user01@demo.test', password: DEMO_PASSWORD };

  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  it('with a valid proof issues a token bound to the key, and a refresh token', async () => {
    const client = await t.newClient();
    const res = await login(creds, client);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ token_type: 'DPoP', expires_in: 300 });

    const claims = decodeJwt(body.access_token as string);
    expect(claims).toMatchObject({ iss: 'zero-trust-guard-demo', aud: 'demo-api', cnf: { jkt: client.jkt } });
    expect(claims.sub).toMatch(/^[0-9a-f-]{36}$/);
    expect(claims.sid).toMatch(/^[0-9a-f-]{36}$/);
    expect(claims.exp! - claims.iat!).toBe(300);
    expect(body.refresh_token).toEqual(expect.any(String));
  });

  it('without a DPoP proof fails, even with the right password', async () => {
    const res = await fetch(`${t.baseUrl}/auth/login`, json(creds));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized', reason: 'invalid_dpop' });
  });

  it('with a proof for another URL fails', async () => {
    const client = await t.newClient();
    const proof = await client.createProof('POST', `${ORIGIN}/somewhere/else`);
    const res = await fetch(`${t.baseUrl}/auth/login`, { ...json(creds), headers: { 'content-type': 'application/json', dpop: proof } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized', reason: 'invalid_dpop' });
  });

  it('answers a wrong password and an unknown user identically', async () => {
    const client = await t.newClient();
    const wrong = await login({ ...creds, password: 'nope' }, client);
    const unknown = await login({ email: 'ghost@demo.test', password: 'nope' }, client);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: 'unauthorized', reason: 'invalid_credentials' });
    expect(await unknown.json()).toEqual({ error: 'unauthorized', reason: 'invalid_credentials' });
  });

  it('rejects unknown fields and malformed bodies with 400 before any hashing', async () => {
    const client = await t.newClient();
    const extra = await login({ ...creds, role: 'admin' }, client);
    expect(extra.status).toBe(400);
    expect(await extra.json()).toMatchObject({ error: 'bad_request', reason: 'validation_failed' });
    expect((await login({ email: 'not-an-email', password: 'x' }, client)).status).toBe(400);
  });

  it('stores only the hash of the refresh token, bound to the key and the session', async () => {
    const client = await t.newClient();
    const body = (await (await login(creds, client)).json()) as { access_token: string; refresh_token: string };
    const { sid } = decodeJwt(body.access_token);
    const { rows } = await t.db.pool.query('SELECT * FROM demo.refresh_tokens WHERE family_id = $1', [sid]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      token_hash: createHash('sha256').update(body.refresh_token).digest('hex'),
      jkt: client.jkt,
      used_at: null,
      revoked_at: null,
    });
    expect(JSON.stringify(rows)).not.toContain(body.refresh_token);
  });
});
