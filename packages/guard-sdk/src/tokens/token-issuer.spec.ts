import { calculateJwkThumbprint, exportJWK, generateKeyPair, jwtVerify } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { DpopClient } from '../client';
import { validateOptions } from '../config/validate-options';
import { JoseAccessTokenVerifier } from '../adapters/jose-access-token.verifier';
import { InvalidLoginProofError, TokenIssuer } from './token-issuer';

const clock = { now: () => new Date() };
const HTU = 'https://api.test/auth/login';
let issuer: TokenIssuer;
let verifier: JoseAccessTokenVerifier;
let pub: Awaited<ReturnType<typeof generateKeyPair>>['publicKey'];

beforeAll(async () => {
  const kp = await generateKeyPair('ES256');
  pub = kp.publicKey;
  issuer = new TokenIssuer({ issuer: 'https://auth.test', audience: 'api', key: kp.privateKey, keyId: 'k1' }, clock);
  verifier = new JoseAccessTokenVerifier(
    validateOptions({ redis: { url: 'x' }, accessToken: { issuer: 'https://auth.test', audience: 'api', key: kp.publicKey } }),
  );
});

describe('TokenIssuer', () => {
  it('issues a short-lived token the guard accepts, bound to the given key', async () => {
    const issued = await issuer.issue({ sub: 'u1', sid: 's1', jkt: 'A'.repeat(43) });
    expect(issued).toMatchObject({ tokenType: 'DPoP', expiresIn: 300, sid: 's1' });
    expect(await verifier.verify(issued.accessToken, { requireBinding: true })).toEqual({
      ok: true,
      token: { sub: 'u1', sid: 's1', jkt: 'A'.repeat(43) },
    });
    const { payload, protectedHeader } = await jwtVerify(issued.accessToken, pub);
    expect(payload.exp! - payload.iat!).toBe(300);
    expect(protectedHeader.kid).toBe('k1');
  });

  it('generates a session id when none is given', async () => {
    const a = await issuer.issue({ sub: 'u', jkt: 'A'.repeat(43) });
    const b = await issuer.issue({ sub: 'u', jkt: 'A'.repeat(43) });
    expect(a.sid).not.toBe(b.sid);
  });

  it.each([0, -1, 3601, 1.5])('rejects ttlSeconds=%s', async (ttlSeconds) => {
    const { privateKey } = await generateKeyPair('ES256');
    expect(() => new TokenIssuer({ issuer: 'i', audience: 'a', key: privateKey, ttlSeconds })).toThrow(/ttlSeconds/);
  });

  describe('issueForProof', () => {
    it('binds the token to the key inside a valid login proof', async () => {
      const client = await DpopClient.create();
      const proof = await client.createProof('POST', HTU);
      const issued = await issuer.issueForProof(proof, { method: 'POST', htu: HTU, sub: 'u1' });
      const res = await verifier.verify(issued.accessToken, { requireBinding: true });
      expect(res).toMatchObject({ ok: true, token: { jkt: client.jkt } });
    });

    it.each([
      ['another path', (c: DpopClient) => c.createProof('POST', 'https://api.test/other')],
      ['another method', (c: DpopClient) => c.createProof('GET', HTU)],
      ['a proof made for an existing token', (c: DpopClient) => c.createProof('POST', HTU, 'some.access.token')],
      ['garbage', async () => 'nope'],
    ])('refuses %s', async (_n, make) => {
      const client = await DpopClient.create();
      await expect(
        issuer.issueForProof(await make(client), { method: 'POST', htu: HTU, sub: 'u1' }),
      ).rejects.toBeInstanceOf(InvalidLoginProofError);
    });
  });
});

describe('DpopClient', () => {
  it('exposes the thumbprint of its public key and keeps the private key non-extractable', async () => {
    const client = await DpopClient.create();
    const proof = await client.createProof('get', 'https://api.test/x?a=1#f', 'tok');
    const [h] = proof.split('.');
    const header = JSON.parse(Buffer.from(h!, 'base64url').toString());
    expect(header).toMatchObject({ typ: 'dpop+jwt', alg: 'ES256' });
    expect(await calculateJwkThumbprint(header.jwk)).toBe(client.jkt);
    expect(header.jwk.d).toBeUndefined();
    await expect(exportJWK((client as unknown as { privateKey: CryptoKey }).privateKey)).rejects.toThrow();
  });

  it('fetch sends a fresh proof every call, and Authorization only once a token is set', async () => {
    const seen: Headers[] = [];
    const client = await DpopClient.create({
      fetch: async (_u, init) => {
        seen.push(init!.headers as Headers);
        return new Response('ok');
      },
    });
    await client.fetch('https://api.test/a', { method: 'POST' });
    client.setAccessToken('tok');
    await client.fetch('https://api.test/a?x=1');
    await client.fetch('https://api.test/a?x=1');
    expect(seen[0]!.get('authorization')).toBeNull();
    expect(seen[1]!.get('authorization')).toBe('DPoP tok');
    expect(new Set(seen.map((h) => h.get('dpop'))).size).toBe(3);
  });
});
