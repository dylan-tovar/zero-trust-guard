import { generateKeyPair, SignJWT, calculateJwkThumbprint, exportJWK, type CryptoKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { validateOptions } from '../config/validate-options';
import { JoseAccessTokenVerifier } from './jose-access-token.verifier';

const NOW = new Date('2026-12-06T12:00:00Z');
const ISS = 'https://auth.test';
const AUD = 'api';
const clock = { now: () => NOW };
const sec = (d: Date) => Math.floor(d.getTime() / 1000);

let signer: CryptoKey;
let other: CryptoKey;
let verifier: JoseAccessTokenVerifier;
let jkt: string;

async function sign(
  claims: Record<string, unknown> = {},
  o: { key?: CryptoKey; alg?: string; iss?: string; aud?: string; exp?: number | null } = {},
) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: o.alg ?? 'ES256' })
    .setIssuer(o.iss ?? ISS)
    .setAudience(o.aud ?? AUD)
    .setIssuedAt(sec(NOW));
  if (o.exp !== null) jwt.setExpirationTime(o.exp ?? sec(NOW) + 300);
  return jwt.sign(o.key ?? signer);
}

beforeAll(async () => {
  const a = await generateKeyPair('ES256');
  const b = await generateKeyPair('ES256');
  signer = a.privateKey;
  other = b.privateKey;
  jkt = await calculateJwkThumbprint(await exportJWK(a.publicKey));
  const options = validateOptions({
    redis: { url: 'redis://x' },
    accessToken: { issuer: ISS, audience: AUD, key: a.publicKey },
  });
  verifier = new JoseAccessTokenVerifier(options, clock);
});

describe('JoseAccessTokenVerifier', () => {
  it('accepts a valid bound token and returns its claims', async () => {
    const token = await sign({ sub: 'u1', sid: 's1', cnf: { jkt } });
    expect(await verifier.verify(token, { requireBinding: true })).toEqual({
      ok: true,
      token: { sub: 'u1', sid: 's1', jkt },
    });
  });

  it.each([
    ['expired', () => sign({ cnf: { jkt } }, { exp: sec(NOW) - 1 })],
    ['other issuer', () => sign({ cnf: { jkt } }, { iss: 'https://evil.test' })],
    ['other audience', () => sign({ cnf: { jkt } }, { aud: 'someone-else' })],
    ['no expiry', () => sign({ cnf: { jkt } }, { exp: null })],
    ['signed with another key', () => sign({ cnf: { jkt } }, { key: other })],
    ['algorithm not allowed', async () => sign({ cnf: { jkt } }, { key: (await generateKeyPair('ES384')).privateKey, alg: 'ES384' })],
    ['garbage', async () => 'not.a.jwt'],
    ['unsecured (alg none)', async () => `${btoa('{"alg":"none"}')}.${btoa('{}')}.`.replaceAll('=', '')],
  ])('rejects %s with invalid_token', async (_name, make) => {
    expect(await verifier.verify(await make(), { requireBinding: true })).toEqual({
      ok: false,
      reason: 'invalid_token',
    });
  });

  it.each([
    ['without cnf', {}],
    ['with cnf but no jkt', { cnf: {} }],
    ['with a malformed jkt', { cnf: { jkt: 'short' } }],
    ['with a non-string jkt', { cnf: { jkt: 42 } }],
  ])('requires binding: token %s is rejected', async (_n, claims) => {
    expect(await verifier.verify(await sign(claims), { requireBinding: true })).toEqual({
      ok: false,
      reason: 'invalid_token',
    });
  });

  it('does not require cnf.jkt when binding is not required', async () => {
    const res = await verifier.verify(await sign({ sub: 'u1' }), { requireBinding: false });
    expect(res).toEqual({ ok: true, token: { sub: 'u1', sid: undefined, jkt: undefined } });
  });
});
