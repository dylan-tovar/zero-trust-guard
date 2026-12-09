import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { createLabClient, tamper } from '../src/lab/static/dpop.js';
import { labModules } from '../src/lab/lab.module.js';
import { bootTestApp, DEMO_PASSWORD, ORIGIN, type TestApp } from './support/test-app.js';

describe('attack lab (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  const newClient = () => createLabClient({ origin: ORIGIN, send: (url, init) => fetch(url.replace(ORIGIN, t.baseUrl), init) });

  async function signIn() {
    const client = await newClient();
    const res = await client.request('POST', '/auth/login', { body: { email: 'user01@demo.test', password: DEMO_PASSWORD } });
    return { client, token: res.body.access_token as string };
  }

  it('serves the page and its assets without credentials', async () => {
    for (const [path, type] of [['/lab', 'text/html'], ['/lab/app.js', 'text/javascript'], ['/lab/dpop.js', 'text/javascript'], ['/lab/i18n.js', 'text/javascript'], ['/lab/lab.css', 'text/css']]) {
      const res = await fetch(`${t.baseUrl}${path}`);
      expect([path, res.status, res.headers.get('content-type')]).toEqual([path, 200, expect.stringContaining(type!)]);
    }
    expect((await fetch(`${t.baseUrl}/lab/lab.controller.ts`)).status).toBe(404);
  });

  it('reports the session score and active blocks the gauge draws', async () => {
    const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { keyPrefix: t.redisPrefix });
    const read = async (sid: string) => (await fetch(`${t.baseUrl}/lab/state/${sid}`)).json();
    const sid = randomUUID();
    expect(await read(sid)).toEqual({ score: 100, sessionBlockedSeconds: null });

    await redis.set(`score:sid:${sid}`, '40', 'EX', 60);
    await redis.set(`block:sid:${sid}`, '1', 'EX', 60);
    expect(await read(sid)).toEqual({ score: 40, sessionBlockedSeconds: expect.any(Number) });
    await redis.quit();

    expect((await fetch(`${t.baseUrl}/lab/state/not*a*sid`)).status).toBe(404);
  });

  it('is left out in production only', () => {
    expect(labModules('production')).toEqual([]);
    expect(labModules('development')).toHaveLength(1);
  });

  it('signs requests the guard accepts, and each attack is refused with its reason', async () => {
    const { client, token } = await signIn();
    expect(await client.request('GET', '/products', { token })).toMatchObject({ status: 200 });

    const bearer = await client.request('GET', '/products', { token, scheme: 'Bearer', proof: null });
    expect(bearer.status).toBe(401);

    const thief = await newClient();
    expect(await thief.request('GET', '/products', { token })).toMatchObject({ status: 401, body: { reason: 'dpop_mismatch' } });

    const proof = await client.proof('GET', '/products', token);
    expect(await client.request('GET', '/products', { token, proof })).toMatchObject({ status: 200 });
    expect(await client.request('GET', '/products', { token, proof })).toMatchObject({ status: 401, body: { reason: 'replay' } });

    const altered = tamper(await client.proof('GET', '/products', token));
    expect(await client.request('GET', '/products', { token, proof: altered })).toMatchObject({ status: 401, body: { reason: 'invalid_dpop' } });
  });
});
