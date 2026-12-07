import { createHash } from 'node:crypto';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { verifyDpopLoginProof, verifyDpopProof, type DpopContext } from './dpop';

const NOW = new Date('2026-12-06T12:00:00Z');
const nowSec = Math.floor(NOW.getTime() / 1000);
const ACCESS_TOKEN = 'header.payload.signature';
const HTU = 'https://api.test/orders/1';
const ath = (t = ACCESS_TOKEN) => createHash('sha256').update(t).digest('base64url');

let priv: CryptoKey;
let jwk: JWK;
let jkt: string;
let ctx: DpopContext;

interface Opts {
  header?: Record<string, unknown>;
  claims?: Record<string, unknown>;
  key?: CryptoKey;
  alg?: string;
}

/** Builds a valid proof by default; each test alters exactly one thing. */
async function proof(o: Opts = {}) {
  const claims: Record<string, unknown> = { jti: 'jti-1', htm: 'GET', htu: HTU, iat: nowSec, ath: ath(), ...o.claims };
  for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];
  const header: Record<string, unknown> = { typ: 'dpop+jwt', alg: o.alg ?? 'ES256', jwk, ...o.header };
  for (const k of Object.keys(header)) if (header[k] === undefined) delete header[k];
  return new SignJWT(claims).setProtectedHeader(header as never).sign(o.key ?? priv);
}

beforeAll(async () => {
  const kp = await generateKeyPair('ES256', { extractable: true });
  priv = kp.privateKey;
  jwk = await exportJWK(kp.publicKey);
  jkt = await calculateJwkThumbprint(jwk);
  ctx = {
    method: 'GET',
    htu: HTU,
    accessToken: ACCESS_TOKEN,
    expectedJkt: jkt,
    now: NOW,
    iatToleranceSeconds: 60,
    algorithms: ['ES256'],
  };
});

const invalid = { ok: false, reason: 'invalid_dpop' };

describe('verifyDpopProof', () => {
  it('accepts a fully valid proof', async () => {
    expect(await verifyDpopProof(await proof(), ctx)).toEqual({ ok: true, jkt, jti: 'jti-1' });
  });

  it('accepts iat exactly at the tolerance boundary, both sides', async () => {
    for (const iat of [nowSec - 60, nowSec + 60]) {
      expect((await verifyDpopProof(await proof({ claims: { iat } }), ctx)).ok).toBe(true);
    }
  });

  describe('each altered field is rejected on its own', () => {
    it.each<[string, () => Promise<string>]>([
      ['typ wrong', () => proof({ header: { typ: 'JWT' } })],
      ['typ missing', () => proof({ header: { typ: undefined } })],
      ['alg not allowed', async () => {
        const k = await generateKeyPair('ES384', { extractable: true });
        return proof({ alg: 'ES384', key: k.privateKey, header: { jwk: await exportJWK(k.publicKey) } });
      }],
      ['jwk missing', () => proof({ header: { jwk: undefined } })],
      ['jwk carries a private key', async () => {
        const k = await generateKeyPair('ES256', { extractable: true });
        return proof({ key: k.privateKey, header: { jwk: await exportJWK(k.privateKey) } });
      }],
      ['signed by a different key than the embedded jwk', async () => proof({ key: (await generateKeyPair('ES256')).privateKey })],
      ['signature tampered', async () => {
        const [h, p, s] = (await proof()).split('.');
        return `${h}.${p}.${s![0] === 'A' ? 'B' : 'A'}${s!.slice(1)}`;
      }],
      ['payload tampered', async () => {
        const [h, , s] = (await proof()).split('.');
        const p = Buffer.from(JSON.stringify({ jti: 'x', htm: 'GET', htu: HTU, iat: nowSec, ath: ath() })).toString('base64url');
        return `${h}.${p}.${s}`;
      }],
      ['htm wrong', () => proof({ claims: { htm: 'POST' } })],
      ['htm missing', () => proof({ claims: { htm: undefined } })],
      ['htu other path', () => proof({ claims: { htu: 'https://api.test/orders/2' } })],
      ['htu other origin', () => proof({ claims: { htu: 'https://evil.test/orders/1' } })],
      ['htu with query', () => proof({ claims: { htu: `${HTU}?a=1` } })],
      ['iat too old', () => proof({ claims: { iat: nowSec - 61 } })],
      ['iat in the future', () => proof({ claims: { iat: nowSec + 61 } })],
      ['iat missing', () => proof({ claims: { iat: undefined } })],
      ['iat not a number', () => proof({ claims: { iat: 'now' } })],
      ['ath wrong', () => proof({ claims: { ath: ath('another.token.value') } })],
      ['ath missing', () => proof({ claims: { ath: undefined } })],
      ['jti missing', () => proof({ claims: { jti: undefined } })],
      ['jti empty', () => proof({ claims: { jti: '' } })],
      ['jti too long', () => proof({ claims: { jti: 'a'.repeat(257) } })],
      ['garbage', async () => 'not-a-jwt'],
    ])('%s', async (_name, make) => {
      expect(await verifyDpopProof(await make(), ctx)).toEqual(invalid);
    });
  });

  it('valid proof from another key than cnf.jkt -> dpop_mismatch', async () => {
    const other = await generateKeyPair('ES256', { extractable: true });
    const p = await proof({ key: other.privateKey, header: { jwk: await exportJWK(other.publicKey) } });
    expect(await verifyDpopProof(p, ctx)).toEqual({ ok: false, reason: 'dpop_mismatch' });
  });

  it('honours a custom algorithm allow-list', async () => {
    const k = await generateKeyPair('ES384', { extractable: true });
    const p = await proof({ alg: 'ES384', key: k.privateKey, header: { jwk: await exportJWK(k.publicKey) } });
    const expectedJkt = await calculateJwkThumbprint(await exportJWK(k.publicKey));
    const res = await verifyDpopProof(p, { ...ctx, algorithms: ['ES256', 'ES384'], expectedJkt });
    expect(res.ok).toBe(true);
  });
});

describe('verifyDpopLoginProof', () => {
  const login = () => ({
    method: ctx.method,
    htu: ctx.htu,
    now: ctx.now,
    iatToleranceSeconds: ctx.iatToleranceSeconds,
    algorithms: ctx.algorithms,
  });

  it('accepts a proof without ath and returns the key to bind the token to', async () => {
    const p = await proof({ claims: { ath: undefined } });
    expect(await verifyDpopLoginProof(p, login())).toEqual({ ok: true, jkt, jti: 'jti-1' });
  });

  it('rejects a proof that carries ath (made for an existing token)', async () => {
    expect(await verifyDpopLoginProof(await proof(), login())).toEqual(invalid);
  });

  it.each([
    ['htm', { htm: 'POST' }],
    ['htu', { htu: 'https://evil.test/orders/1' }],
    ['iat', { iat: nowSec - 61 }],
  ])('still checks %s', async (_n, claims) => {
    expect(await verifyDpopLoginProof(await proof({ claims: { ath: undefined, ...claims } }), login())).toEqual(invalid);
  });
});
