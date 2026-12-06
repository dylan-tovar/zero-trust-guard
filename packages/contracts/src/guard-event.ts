/** How the SDK acts on a request: `observe` only reports, `enforce` may reject. */
export type GuardMode = 'observe' | 'enforce';

/** Outcome the SDK recorded for a request. */
export type GuardDecision = 'allow' | 'deny';

/**
 * One line of the NDJSON event stream the SDK sends to the risk engine.
 * Phase 0 shape; PRD 3 will extend it.
 */
export interface GuardEvent {
  /** ISO-8601 timestamp. */
  readonly ts: string;
  readonly requestId: string;
  readonly mode: GuardMode;
  readonly decision: GuardDecision;
  readonly method: string;
  readonly path: string;
}
