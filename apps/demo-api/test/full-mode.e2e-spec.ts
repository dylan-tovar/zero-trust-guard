import { decodeJwt } from 'jose';
import { Redis } from 'ioredis';
import { DEMO_PASSWORD, json, ORIGIN, bootTestApp, type TestApp } from './support/test-app.js';

type Client = Awaited<ReturnType<TestApp['newClient']>>;

// Smoke tests of the SDK wired into the demo. The SDK's own suite owns the deep cases.
describe('API-05: the SDK in full mode in front of the demo', () => {
  let t: TestApp;
  let redis: Redis;

  beforeAll(async () => {
    t = await bootTestApp({ mode: 'full' });
    redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  });
  afterAll(async () => {
    const keys = await redis.keys(`${t.redisPrefix}*`);
    if (keys.length) await redis.del(...keys);
    redis.disconnect();
    await t.close();
  });

  const login = async (client: Client) => {
    const res = await client.fetch(`${ORIGIN}/auth/login`, json({ email: 'user11@demo.test', password: DEMO_PASSWORD }));
    const { access_token } = (await res.json()) as { access_token: string };
    client.setAccessToken(access_token);
    return access_token;
  };
  /** A request the way a thief would build it: someone's token, with a proof made by `signer`. */
  const request = async (signer: Client, token: string, path: string, proofOverride?: string) =>
    fetch(`${t.baseUrl}${path}`, {
      headers: { authorization: `DPoP ${token}`, dpop: proofOverride ?? (await signer.createProof('GET', `${ORIGIN}${path}`, token)) },
    });
  const body = async (res: Response) => ({ status: res.status, body: await res.json() });

  it('lets a legitimate client log in and use a protected route', async () => {
    const client = await t.newClient();
    await login(client);
    expect((await client.fetch(`${ORIGIN}/products`)).status).toBe(200);
  });

  it('keeps /health public', async () => {
    expect((await fetch(`${t.baseUrl}/health`)).status).toBe(200);
  });

  it('rejects a valid token with no proof', async () => {
    const token = await login(await t.newClient());
    const res = await fetch(`${t.baseUrl}/products`, { headers: { authorization: `DPoP ${token}` } });
    expect(await body(res)).toEqual({ status: 401, body: { error: 'unauthorized', reason: 'invalid_dpop' } });
  });

  it('rejects a stolen token used as a plain Bearer token', async () => {
    const token = await login(await t.newClient());
    const res = await fetch(`${t.baseUrl}/products`, { headers: { authorization: `Bearer ${token}` } });
    expect(await body(res)).toEqual({ status: 401, body: { error: 'unauthorized', reason: 'invalid_token' } });
  });

  it('rejects a stolen token presented with the thief’s own key', async () => {
    const owner = await t.newClient();
    const thief = await t.newClient();
    const token = await login(owner);
    expect(await body(await request(thief, token, '/products'))).toEqual({
      status: 401,
      body: { error: 'unauthorized', reason: 'dpop_mismatch' },
    });
  });

  it('rejects a replayed proof and a proof with an altered signature', async () => {
    const client = await t.newClient();
    const token = await login(client);
    const proof = await client.createProof('GET', `${ORIGIN}/products`, token);
    expect((await request(client, token, '/products', proof)).status).toBe(200);
    expect(await body(await request(client, token, '/products', proof))).toEqual({
      status: 401,
      body: { error: 'unauthorized', reason: 'replay' },
    });

    const fresh = await client.createProof('GET', `${ORIGIN}/products`, token);
    const tampered = `${fresh.slice(0, -4)}${fresh.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`;
    expect((await request(client, token, '/products', tampered)).status).toBe(401);
  });

  it('applies the minimum score of each route', async () => {
    const client = await t.newClient();
    const token = await login(client);
    const { sid } = decodeJwt(token);
    await redis.set(`${t.redisPrefix}score:sid:${String(sid)}`, '40');

    expect((await client.fetch(`${ORIGIN}/products`)).status).toBe(200); // needs 30
    expect(await body(await client.fetch(`${ORIGIN}/orders/1`))).toEqual({
      status: 403,
      body: { error: 'forbidden', reason: 'low_score' },
    }); // needs 50
    expect((await client.fetch(`${ORIGIN}/transfers`, json({}))).status).toBe(403); // needs 70
  });
});
