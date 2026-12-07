import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { ACCESS_TOKEN_KEYS, type AccessTokenKeys } from '../src/modules/auth/access-token-keys.js';
import { DEMO_PASSWORD, json, ORIGIN, bootTestApp, type TestApp } from './support/test-app.js';

type Client = Awaited<ReturnType<TestApp['newClient']>>;

describe('API-02: products and orders', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  const signedIn = async (email: string): Promise<Client> => {
    const client = await t.newClient();
    const res = await client.fetch(`${ORIGIN}/auth/login`, json({ email, password: DEMO_PASSWORD }));
    client.setAccessToken(((await res.json()) as { access_token: string }).access_token);
    return client;
  };
  const orderIdsOf = async (email: string) =>
    (await t.db.pool.query<{ id: string }>('SELECT o.id FROM demo.orders o JOIN demo.users u ON u.id = o.user_id WHERE u.email = $1 ORDER BY o.id', [email]))
      .rows.map((r) => Number(r.id));

  describe('GET /products', () => {
    it('lists the catalogue for a signed-in user', async () => {
      const res = await (await signedIn('user01@demo.test')).fetch(`${ORIGIN}/products`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Array<{ id: number; name: string; priceCents: number }>;
      expect(body).toHaveLength(12);
      expect(body[0]).toEqual({ id: 1, name: 'Notebook', priceCents: 1200 });
    });

    it('needs a token', async () => {
      const res = await fetch(`${t.baseUrl}/products`);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthorized', reason: 'invalid_token' });
    });
  });

  describe('GET /orders/:id', () => {
    it('returns the caller’s own order', async () => {
      const [mine] = await orderIdsOf('user01@demo.test');
      const res = await (await signedIn('user01@demo.test')).fetch(`${ORIGIN}/orders/${mine}`);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: mine, status: expect.any(String), totalCents: expect.any(Number) });
    });

    it('answers somebody else’s order exactly like one that does not exist', async () => {
      const [theirs] = await orderIdsOf('user02@demo.test');
      const client = await signedIn('user01@demo.test');
      const foreign = await client.fetch(`${ORIGIN}/orders/${theirs}`);
      const missing = await client.fetch(`${ORIGIN}/orders/999999`);
      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await foreign.json()).toEqual(await missing.json());
    });

    it('lets the simulated attacker read only their own orders while enumerating every id', async () => {
      const attacker = await signedIn('attacker@demo.test');
      const own = new Set(await orderIdsOf('attacker@demo.test'));
      const total = Number((await t.db.pool.query('SELECT count(*) FROM demo.orders')).rows[0].count);
      let readable = 0;
      for (let id = 1; id <= total; id++) {
        const res = await attacker.fetch(`${ORIGIN}/orders/${id}`);
        if (res.status === 200) {
          readable++;
          expect(own.has(id)).toBe(true);
        } else {
          expect(res.status).toBe(404);
        }
      }
      expect(readable).toBe(own.size);
    });

    it('rejects ids that are not positive integers without touching the database badly', async () => {
      const client = await signedIn('user01@demo.test');
      expect((await client.fetch(`${ORIGIN}/orders/abc`)).status).toBe(400);
      expect((await client.fetch(`${ORIGIN}/orders/0`)).status).toBe(404);
      expect((await client.fetch(`${ORIGIN}/orders/-5`)).status).toBe(404);
      expect((await client.fetch(`${ORIGIN}/orders/99999999999999999999`)).status).toBe(404);
    });
  });

  describe('the demo checks tokens itself, whatever mode the SDK runs in', () => {
    const forge = async (claims: { iss?: string; aud?: string; exp?: number | string }, key?: AccessTokenKeys['privateKey']) => {
      const keys = t.app.get<AccessTokenKeys>(ACCESS_TOKEN_KEYS);
      return new SignJWT({ sid: randomUUID() })
        .setProtectedHeader({ alg: 'ES256' })
        .setIssuer(claims.iss ?? 'zero-trust-guard-demo')
        .setAudience(claims.aud ?? 'demo-api')
        .setSubject(randomUUID())
        .setIssuedAt()
        .setExpirationTime(claims.exp ?? '5m')
        .sign((key ?? keys.privateKey) as never);
    };
    const get = (token: string) => fetch(`${t.baseUrl}/products`, { headers: { authorization: `Bearer ${token}` } });

    it('accepts a correctly signed token', async () => {
      expect((await get(await forge({}))).status).toBe(200);
    });

    it.each([
      ['wrong issuer', { iss: 'someone-else' }],
      ['wrong audience', { aud: 'other-api' }],
      ['expired', { exp: Math.floor(Date.now() / 1000) - 10 }],
    ])('rejects a token with %s', async (_name, claims) => {
      expect((await get(await forge(claims))).status).toBe(401);
    });

    it('rejects a token signed with another key and an unsigned token', async () => {
      const { generateKeyPair } = await import('jose');
      expect((await get(await forge({}, (await generateKeyPair('ES256')).privateKey))).status).toBe(401);
      const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"x","sid":"y"}').toString('base64url')}.`;
      expect((await get(unsigned)).status).toBe(401);
    });
  });
});
