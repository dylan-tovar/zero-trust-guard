import { SignJWT, jwtVerify } from 'jose';
import { generatePrivateJwk, loadAccessTokenKeys } from './access-token-keys.js';

describe('loadAccessTokenKeys', () => {
  it('loads a configured key whose public half verifies what the private half signs', async () => {
    const keys = await loadAccessTokenKeys(await generatePrivateJwk(), false);
    const jwt = await new SignJWT({ ok: true }).setProtectedHeader({ alg: 'ES256' }).sign(keys.privateKey);
    await expect(jwtVerify(jwt, keys.publicKey)).resolves.toBeDefined();
    expect(keys.ephemeral).toBe(false);
  });

  it('makes a throwaway key only when allowed', async () => {
    expect((await loadAccessTokenKeys(undefined, true)).ephemeral).toBe(true);
    await expect(loadAccessTokenKeys(undefined, false)).rejects.toThrow(/required in production/);
  });

  it('refuses a key that is not an ES256 private JWK', async () => {
    await expect(loadAccessTokenKeys('not json', true)).rejects.toThrow(/not valid JSON/);
    await expect(loadAccessTokenKeys(JSON.stringify({ kty: 'oct', k: 'AAAA' }), true)).rejects.toThrow(/ES256/);
    const { d: _d, ...publicOnly } = JSON.parse(await generatePrivateJwk());
    await expect(loadAccessTokenKeys(JSON.stringify(publicOnly), true)).rejects.toThrow(/private JWK/);
  });
});
