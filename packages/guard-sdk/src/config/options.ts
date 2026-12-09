import type { CryptoKey, JWK, JWTVerifyGetKey, KeyObject } from 'jose';
import type { EventSink } from '../ports/event-sink';

/**
 * How aggressively the SDK acts on a request.
 * - `observe`: never rejects; marks what it would have rejected.
 * - `rate-limit`: enforces blocks and rate limits only.
 * - `full`: also requires DPoP-bound tokens, anti-replay and the route score.
 */
export type ZeroTrustMode = 'observe' | 'rate-limit' | 'full';

/** Policy when Redis or the risk engine cannot be verified. */
export type EngineDownPolicy = 'fail-closed-sensitive' | 'fail-open';

/** Asymmetric algorithms accepted for DPoP proofs. */
export type DpopAlgorithm = 'ES256' | 'ES384' | 'ES512' | 'EdDSA' | 'PS256' | 'RS256';

/** Key material (or a resolver such as `createRemoteJWKSet`) that verifies access tokens. */
export type AccessTokenKey = CryptoKey | KeyObject | JWK | Uint8Array | JWTVerifyGetKey;

/** The slice of an HTTP request the SDK looks at. Framework-agnostic on purpose. */
export interface ZeroTrustRequest {
  readonly method: string;
  readonly path: string;
  readonly ip?: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

export interface ZeroTrustOptions {
  /** Defaults to `observe`. */
  readonly mode?: ZeroTrustMode;
  readonly redis: {
    readonly url: string;
    /** Prepended to every key, so an existing Redis can be shared. */
    readonly keyPrefix?: string;
  };
  /**
   * Where events are sent (`<url>/v1/events`) and the key that authenticates them. Empty values mean "no engine",
   * so `process.env.ENGINE_URL ?? ''` is safe. Ignored when `eventSink` is set.
   */
  readonly riskEngine?: { readonly url: string; readonly apiKey: string };
  /** Public origin used to build `htu`. Never derived from request headers. */
  readonly publicOrigin?: string;
  /** Extracts the session id (`sid`) from the request. */
  readonly sessionId?: (req: ZeroTrustRequest) => string | undefined;
  readonly onEngineDown?: EngineDownPolicy;
  /** Receives one record per request. Defaults to the logger, plus the NDJSON emitter when `riskEngine` is set. */
  readonly eventSink?: EventSink;
  readonly accessToken?: {
    readonly issuer: string;
    readonly audience: string;
    readonly key: AccessTokenKey;
    /** Defaults to the same list as `dpop.algorithms`. */
    readonly algorithms?: readonly string[];
  };
  readonly rate?: {
    /** Requests per session (or per IP without a session) in each window. Default 100. */
    readonly limit?: number;
    readonly windowSeconds?: number;
    /** In-memory pre-limit per IP, applied before any signature work. Default `limit * 10`. */
    readonly ipLimit?: number;
  };
  /**
   * Counts, per route, what a stricter mode would reject, so `guard-cli readiness` can tell when moving up is safe.
   * On by default; it writes a few counters to the guard's Redis every few seconds, never on the request path.
   * `false` turns it off.
   */
  readonly readiness?: false | { readonly retentionHours?: number };
  /**
   * Keeps the last events in a capped Redis Stream (`<keyPrefix>events`) so `guard-cli events` can show which
   * requests a stricter mode would reject. Off by default. `ip`, `sid`, `userAgent` and `jkt` are left out unless
   * `includeIdentifiers` is true. `maxLen` is approximate (default 10000).
   */
  readonly eventStream?: false | { readonly maxLen?: number; readonly includeIdentifiers?: boolean };
  readonly dpop?: {
    readonly iatToleranceSeconds?: number;
    readonly jtiTtlSeconds?: number;
    readonly algorithms?: readonly DpopAlgorithm[];
  };
}

/** Options after validation, with every default applied. */
export interface ResolvedOptions {
  readonly mode: ZeroTrustMode;
  readonly redis: { readonly url: string; readonly keyPrefix: string };
  readonly riskEngine?: { readonly url: string; readonly apiKey: string };
  readonly publicOrigin?: string;
  readonly sessionId?: (req: ZeroTrustRequest) => string | undefined;
  readonly onEngineDown: EngineDownPolicy;
  readonly eventSink?: EventSink;
  readonly accessToken?: NonNullable<ZeroTrustOptions['accessToken']>;
  readonly readiness: false | { readonly retentionHours: number };
  readonly eventStream: false | { readonly maxLen: number; readonly includeIdentifiers: boolean };
  readonly rate: { readonly limit: number; readonly windowSeconds: number; readonly ipLimit: number };
  readonly dpop: {
    readonly iatToleranceSeconds: number;
    readonly jtiTtlSeconds: number;
    readonly algorithms: readonly DpopAlgorithm[];
  };
}

export const ZERO_TRUST_OPTIONS = Symbol('ZERO_TRUST_OPTIONS');
