import { SignJWT, generateKeyPair } from 'jose';
import { randomUUID } from 'node:crypto';
import { ACCESS_TOKEN_KEYS, type AccessTokenKeys } from '../src/modules/auth/access-token-keys.js';
import { bootTestApp, type TestApp } from './support/test-app.js';

// The SDK runs in observe mode here, so it rejects nothing: any 401 comes from the demo's own guard.
describe('the demo checks tokens itself, whatever mode the SDK runs in', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp({ mode: 'observe' });
  });
  afterAll(() => t.close());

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
    expect((await get(await forge({}, (await generateKeyPair('ES256')).privateKey))).status).toBe(401);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"x","sid":"y"}').toString('base64url')}.`;
    expect((await get(unsigned)).status).toBe(401);
  });
});
