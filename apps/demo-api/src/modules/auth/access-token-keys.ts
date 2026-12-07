import { exportJWK, generateKeyPair, importJWK, type CryptoKey, type JWK } from 'jose';

export const ACCESS_TOKEN_KEYS = Symbol('ACCESS_TOKEN_KEYS');

/** The key pair behind the access tokens: the demo signs with one half, the guard verifies with the other. */
export interface AccessTokenKeys {
  readonly privateKey: CryptoKey | Uint8Array;
  readonly publicKey: CryptoKey | Uint8Array;
  /** True when the key was generated at boot and dies with the process. */
  readonly ephemeral: boolean;
}

/**
 * Loads the signing key from a private JWK, or makes a throwaway one when
 * `allowEphemeral` is set. Anything but an ES256 private key is refused, so a
 * wrong paste fails at boot instead of on the first login.
 */
export async function loadAccessTokenKeys(privateJwk: string | undefined, allowEphemeral: boolean): Promise<AccessTokenKeys> {
  if (!privateJwk) {
    if (!allowEphemeral) throw new Error('ACCESS_TOKEN_PRIVATE_JWK is required in production (run `pnpm keys:generate`)');
    const pair = await generateKeyPair('ES256', { extractable: true });
    return { ...pair, ephemeral: true };
  }
  let jwk: JWK;
  try {
    jwk = JSON.parse(privateJwk) as JWK;
  } catch {
    throw new Error('ACCESS_TOKEN_PRIVATE_JWK is not valid JSON');
  }
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.d !== 'string') {
    throw new Error('ACCESS_TOKEN_PRIVATE_JWK must be an ES256 (P-256) private JWK');
  }
  const { d: _secret, ...publicJwk } = jwk;
  return {
    privateKey: await importJWK(jwk, 'ES256'),
    publicKey: await importJWK(publicJwk, 'ES256'),
    ephemeral: false,
  };
}

/** Prints a fresh private JWK, ready to paste into `.env`. */
export async function generatePrivateJwk(): Promise<string> {
  const { privateKey } = await generateKeyPair('ES256', { extractable: true });
  return JSON.stringify(await exportJWK(privateKey));
}
