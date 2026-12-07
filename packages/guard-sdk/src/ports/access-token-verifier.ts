import type { Reason } from '../domain/reasons';

export interface VerifiedAccessToken {
  /** Subject (user id), when the token carries one. */
  readonly sub?: string;
  /** Session id claim, when present. */
  readonly sid?: string;
  /** SHA-256 thumbprint of the key the token is bound to (`cnf.jkt`). */
  readonly jkt?: string;
}

export type AccessTokenResult =
  | { readonly ok: true; readonly token: VerifiedAccessToken }
  | { readonly ok: false; readonly reason: Extract<Reason, 'invalid_token'> };

export interface AccessTokenVerifier {
  /**
   * Checks signature, issuer, audience and expiry. With `requireBinding`
   * the token must also carry `cnf.jkt`. Never throws on a bad token.
   */
  verify(token: string, opts: { requireBinding: boolean }): Promise<AccessTokenResult>;
}
