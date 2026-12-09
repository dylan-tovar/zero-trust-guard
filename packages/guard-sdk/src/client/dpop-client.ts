import { base64url, calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import type { DpopAlgorithm } from '../config/options';
import { openKeyStore } from './key-store';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface PersistOptions {
  /** Keeps separate keys, for example one per API. Default `default`. */
  name?: string;
  algorithm?: DpopAlgorithm;
}

const slot = (opts: PersistOptions) => `${opts.name ?? 'default'}:${opts.algorithm ?? 'ES256'}`;

/**
 * Small DPoP client: owns a key pair, signs proofs, and adds the right
 * headers to `fetch`. The private key is non-extractable by default, so
 * script access to the client cannot copy it out.
 */
export class DpopClient {
  private accessToken?: string;

  private constructor(
    private readonly privateKey: CryptoKey,
    private readonly publicJwk: JWK,
    readonly jkt: string,
    private readonly algorithm: DpopAlgorithm,
    private readonly fetchImpl: FetchLike,
  ) {}

  /** Generates a fresh key pair. */
  static async create(opts: { algorithm?: DpopAlgorithm; fetch?: FetchLike } = {}): Promise<DpopClient> {
    const algorithm = opts.algorithm ?? 'ES256';
    const pair = await generateKeyPair(algorithm, { extractable: false });
    return DpopClient.fromKeyPair(pair, { algorithm, fetch: opts.fetch });
  }

  /**
   * Browser only: reuses the key pair kept in IndexedDB, creating it the first
   * time, so a reload does not lose it. The private key stays non-extractable,
   * but script running in your page can still use it to sign.
   */
  static async persistent(opts: PersistOptions & { fetch?: FetchLike } = {}): Promise<DpopClient> {
    const algorithm = opts.algorithm ?? 'ES256';
    const store = await openKeyStore();
    try {
      const pair =
        (await store.get(slot(opts))) ??
        (await store.addIfAbsent(slot(opts), await generateKeyPair(algorithm, { extractable: false })));
      return await DpopClient.fromKeyPair(pair, { algorithm, fetch: opts.fetch });
    } finally {
      store.close();
    }
  }

  /** Deletes the stored key pair, for logout. Tokens bound to it stop being usable by this browser. */
  static async forget(opts: PersistOptions = {}): Promise<void> {
    const store = await openKeyStore();
    try {
      await store.delete(slot(opts));
    } finally {
      store.close();
    }
  }

  /** Reuses an existing key pair, for example one stored in IndexedDB. */
  static async fromKeyPair(
    pair: { privateKey: CryptoKey; publicKey: CryptoKey },
    opts: { algorithm?: DpopAlgorithm; fetch?: FetchLike } = {},
  ): Promise<DpopClient> {
    const jwk = await exportJWK(pair.publicKey);
    return new DpopClient(
      pair.privateKey,
      jwk,
      await calculateJwkThumbprint(jwk),
      opts.algorithm ?? 'ES256',
      opts.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    );
  }

  setAccessToken(token: string | undefined): void {
    this.accessToken = token;
  }

  /**
   * Signs a proof for one request. `url` may carry a query or fragment; they
   * are dropped from `htu`. Pass `accessToken` to bind the proof to a token
   * (`ath`); leave it out for a login request.
   */
  async createProof(method: string, url: string, accessToken?: string): Promise<string> {
    const target = new URL(url);
    const claims: Record<string, unknown> = {
      jti: globalThis.crypto.randomUUID(),
      htm: method.toUpperCase(),
      htu: `${target.origin}${target.pathname}`,
      iat: Math.floor(Date.now() / 1000),
    };
    if (accessToken) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessToken));
      claims.ath = base64url.encode(new Uint8Array(digest));
    }
    return new SignJWT(claims)
      .setProtectedHeader({ typ: 'dpop+jwt', alg: this.algorithm, jwk: this.publicJwk })
      .sign(this.privateKey);
  }

  /**
   * `fetch` that sends the DPoP proof, and the token when one is set. A new
   * proof is made for every call: proofs are single use.
   */
  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    headers.set('DPoP', await this.createProof(method, url, this.accessToken));
    if (this.accessToken) headers.set('Authorization', `DPoP ${this.accessToken}`);
    return this.fetchImpl(url, { ...init, method, headers });
  }
}
