/** How the SDK acts on a request. */
export type GuardMode = 'observe' | 'rate-limit' | 'full';

/**
 * One line of the NDJSON stream the SDK sends to the risk engine (`POST /v1/events`).
 * A reference copy: the SDK and the engine each define this shape themselves, so the published SDK
 * never imports this private package. The engine's validator is the source of truth
 * (`apps/risk-engine/src/domain/event.ts`); a test there pins it against the real SDK.
 *
 * It never carries tokens, DPoP proofs or passwords.
 */
export interface GuardEvent {
  /** Unique id; lets the engine drop duplicates. Letters, digits, `_`, `.`, `-`. */
  readonly eventId: string;
  /** ISO-8601, the SDK's clock. */
  readonly ts: string;
  /** Session; absent when the request did not pass authentication. */
  readonly sid?: string;
  /** The user of the session, when the SDK verified the token. */
  readonly sub?: string;
  readonly ip?: string;
  readonly userAgent?: string;
  readonly method: string;
  /** Route template, e.g. `/orders/:id`. */
  readonly route?: string;
  /** Real path, without query string. */
  readonly path: string;
  /** Opaque hash of the path and the sorted query, only when the request had a query. Never the query itself. */
  readonly resource?: string;
  /** The request went to a route the application marked sensitive (`@MinTrustScore`). */
  readonly sensitive?: boolean;
  /** The request was a sign-in attempt (`@LoginRoute()`); the status says whether it failed. */
  readonly login?: boolean;
  /** Opaque hash of who tried to sign in. Never the account itself. */
  readonly account?: string;
  /** The status the client received. */
  readonly status: number;
  /** The SDK's reason code, e.g. `replay`. */
  readonly reason?: string;
  /** Thumbprint of the DPoP key, when the proof was valid. */
  readonly jkt?: string;
  readonly latencyMs?: number;
  readonly mode?: GuardMode;
  readonly sdkVersion?: string;
}
