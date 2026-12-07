import { createHash, timingSafeEqual } from 'node:crypto';
import { calculateJwkThumbprint, EmbeddedJWK, jwtVerify, type JWSAlgorithm, type JWK } from 'jose';
import type { DpopAlgorithm } from '../config/options';

export interface DpopContext {
  /** HTTP method of the request being checked. */
  readonly method: string;
  /** Expected `htu`, built with `buildHtu`. */
  readonly htu: string;
  /** The raw access token the proof must be bound to (`ath`). */
  readonly accessToken: string;
  /** `cnf.jkt` of the access token. */
  readonly expectedJkt: string;
  readonly now: Date;
  readonly iatToleranceSeconds: number;
  readonly algorithms: readonly DpopAlgorithm[];
}

export type DpopResult =
  | { readonly ok: true; readonly jkt: string; readonly jti: string }
  | { readonly ok: false; readonly reason: 'invalid_dpop' | 'dpop_mismatch' };

const MAX_JTI_LENGTH = 256; // bounds the size of the Redis key a client can make us write
const PRIVATE_JWK_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k', 'oth'];
const INVALID = { ok: false, reason: 'invalid_dpop' } as const;

function sha256Base64Url(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Validates a DPoP proof (RFC 9449 §4.3): `typ`, allowed `alg`, signature with
 * the embedded `jwk`, `htm`, `htu`, `iat` window, `ath`, and that the key
 * matches the token's `cnf.jkt`. Does NOT check `jti` reuse: that needs Redis
 * and must only happen after this passes.
 */
export async function verifyDpopProof(proof: string, ctx: DpopContext): Promise<DpopResult> {
  try {
    const { payload, protectedHeader } = await jwtVerify(proof, EmbeddedJWK, {
      typ: 'dpop+jwt',
      algorithms: [...ctx.algorithms] as JWSAlgorithm[],
      requiredClaims: ['jti', 'htm', 'htu', 'iat'],
      currentDate: ctx.now,
    });

    const jwk = protectedHeader.jwk as JWK | undefined;
    if (!jwk || PRIVATE_JWK_MEMBERS.some((m) => m in jwk)) return INVALID;

    const { jti, htm, htu, iat, ath } = payload;
    if (typeof jti !== 'string' || jti.length === 0 || jti.length > MAX_JTI_LENGTH) return INVALID;
    if (htm !== ctx.method) return INVALID;
    if (htu !== ctx.htu) return INVALID;
    if (typeof iat !== 'number' || !Number.isFinite(iat)) return INVALID;
    if (Math.abs(ctx.now.getTime() / 1000 - iat) > ctx.iatToleranceSeconds) return INVALID;
    if (typeof ath !== 'string' || !safeEqual(ath, sha256Base64Url(ctx.accessToken))) return INVALID;

    const jkt = await calculateJwkThumbprint(jwk);
    if (!safeEqual(jkt, ctx.expectedJkt)) return { ok: false, reason: 'dpop_mismatch' };
    return { ok: true, jkt, jti };
  } catch {
    return INVALID;
  }
}
