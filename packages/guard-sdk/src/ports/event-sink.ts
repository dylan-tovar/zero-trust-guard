import type { Reason } from '../domain/reasons';
import type { ZeroTrustMode } from '../config/options';

export type AuthScheme = 'dpop' | 'bearer' | 'none' | 'other';

/** What the SDK reports for every request, accepted or rejected. */
export interface GuardEventRecord {
  /** ISO-8601 timestamp. */
  readonly ts: string;
  readonly mode: ZeroTrustMode;
  readonly method: string;
  /** Path without query string. */
  readonly path: string;
  /**
   * An opaque hash of the path and the sorted query, only when the request had a query. It lets the risk engine tell
   * `/orders?id=1` from `/orders?id=2` without ever receiving the query. Absent otherwise: the path is the resource.
   */
  readonly resource?: string;
  readonly decision: 'allow' | 'reject';
  readonly reason?: Reason;
  /** A check failed that the current mode did not enforce. */
  readonly would_reject: boolean;
  readonly would_reject_reason?: Reason;
  /** Allowed only because the failure policy says to fail open. */
  readonly degraded: boolean;
  readonly sid?: string;
  /** The user of the token. Only in full mode, where the token is verified; the engine remembers repeat offenders by it. */
  readonly sub?: string;
  readonly ip?: string;
  readonly route_kind: 'public' | 'sensitive' | 'low-risk';
  /** True on a route marked `@LoginRoute()`: the request is a sign-in attempt, whose outcome is the status. */
  readonly login?: true;
  /** Opaque hash of who tried to sign in, from `@LoginRoute({ account })`. Never the account itself. */
  readonly account?: string;
  /** Unique per request. Lets the risk engine drop an event that arrives twice. */
  readonly eventId?: string;
  /**
   * The status the client actually received, including the one the route handler chose.
   * Set when the event is emitted as the response closes (Express and Fastify); absent on other servers.
   */
  readonly status?: number;
  /** Time from the start of the guard to the end of the response, in milliseconds. Same availability as `status`. */
  readonly latencyMs?: number;
  readonly userAgent?: string;
  /** The route template, e.g. `/orders/:id`, when the framework exposes it. */
  readonly route?: string;
  /**
   * Which `Authorization` scheme the request used. Never the credential itself. It tells how many clients already
   * speak DPoP before `full` mode starts requiring it.
   */
  readonly auth_scheme?: AuthScheme;
  /** Thumbprint of the DPoP key that signed the request, when the proof was valid. */
  readonly jkt?: string;
  readonly sdkVersion?: string;
}

/**
 * Receives one record per request. Implementations must not throw into the
 * request path, and must never receive tokens or proofs. The NDJSON emitter to
 * the risk engine (TEL-01) is one implementation.
 */
export interface EventSink {
  emit(event: GuardEventRecord): void | Promise<void>;
  /** Called once when the application shuts down: flush what is buffered. Optional. */
  close?(): Promise<void>;
}
