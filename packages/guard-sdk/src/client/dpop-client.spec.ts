import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from 'jose';
import { describe, expect, it } from 'vitest';
import { DpopClient } from './dpop-client';
import { openKeyStore } from './key-store';

describe('DpopClient in a browser', () => {
  it('imports no Node module', () => {
    for (const file of readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))) {
      expect(readFileSync(`${__dirname}/${file}`, 'utf8')).not.toMatch(/from 'node:/);
    }
  });

  it('binds the proof to the token with the SHA-256 of it', async () => {
    const client = await DpopClient.create();
    const proof = await client.createProof('get', 'https://api.test/orders?x=1', 'a.token');
    expect(decodeJwt(proof)).toMatchObject({
      htm: 'GET',
      htu: 'https://api.test/orders',
      ath: createHash('sha256').update('a.token').digest('base64url'),
    });
    await jwtVerify(proof, await importJWK(decodeProtectedHeader(proof).jwk!, 'ES256'));
  });
});

describe('DpopClient.persistent', () => {
  it('signs with the same key after a reload, and a name keeps keys apart', async () => {
    const first = await DpopClient.persistent({ name: 'app' });
    expect((await DpopClient.persistent({ name: 'app' })).jkt).toBe(first.jkt);
    expect((await DpopClient.persistent({ name: 'other' })).jkt).not.toBe(first.jkt);
  });

  it('keeps one key when two tabs start at once', async () => {
    const [a, b] = await Promise.all([DpopClient.persistent({ name: 'race' }), DpopClient.persistent({ name: 'race' })]);
    expect(a.jkt).toBe(b.jkt);
  });

  it('forgets the key on logout', async () => {
    const before = await DpopClient.persistent({ name: 'logout' });
    await DpopClient.forget({ name: 'logout' });
    expect((await DpopClient.persistent({ name: 'logout' })).jkt).not.toBe(before.jkt);
  });

  it('stores a private key that cannot be exported', async () => {
    await DpopClient.persistent({ name: 'sealed' });
    const store = await openKeyStore();
    const pair = await store.get('sealed:ES256');
    store.close();
    expect(pair?.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('jwk', pair!.privateKey)).rejects.toThrow();
  });
});
