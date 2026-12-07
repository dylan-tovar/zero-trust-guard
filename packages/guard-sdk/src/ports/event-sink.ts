import type { Reason } from '../domain/reasons';
import type { ZeroTrustMode } from '../config/options';

/** What the SDK reports for every request, accepted or rejected. */
export interface GuardEventRecord {
  /** ISO-8601 timestamp. */
  readonly ts: string;
  readonly mode: ZeroTrustMode;
  readonly method: string;
  /** Path without query string. */
  readonly path: string;
  readonly decision: 'allow' | 'reject';
  readonly reason?: Reason;
  /** A check failed that the current mode did not enforce. */
  readonly would_reject: boolean;
  readonly would_reject_reason?: Reason;
  /** Allowed only because the failure policy says to fail open. */
  readonly degraded: boolean;
  readonly sid?: string;
  readonly ip?: string;
  readonly route_kind: 'public' | 'sensitive' | 'low-risk';
}

/**
 * Receives one record per request. Implementations must not throw into the
 * request path, and must never receive tokens or proofs. The NDJSON emitter to
 * the risk engine (TEL-01) plugs in here in v0.2.
 */
export interface EventSink {
  emit(event: GuardEventRecord): void | Promise<void>;
}
