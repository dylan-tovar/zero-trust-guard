export interface StateCheckInput {
  readonly ip?: string;
  readonly sid?: string;
  /** The user of a verified token (full mode), to look up a restriction on the account. */
  readonly sub?: string;
  /** Key thumbprint and proof id. Both present only when anti-replay applies (full mode). */
  readonly jti?: { readonly jkt: string; readonly id: string };
  readonly rate: { readonly limit: number; readonly windowSeconds: number };
  readonly jtiTtlSeconds: number;
}

export type StateCheckResult =
  | { readonly status: 'blocked_ip' | 'blocked_sid' | 'replay' | 'rate' }
  | {
      readonly status: 'ok';
      /** Current trust score published by the engine; `null` when there is none. */
      readonly score: number | null;
      /** Whether the engine's heartbeat key is alive. */
      readonly engineAlive: boolean;
      /** Highest score the engine allows the account right now; absent when it is not restricted. */
      readonly restrictedScore?: number;
    };

/** Thrown when Redis cannot answer (down, timeout, protocol error). */
export class StateUnavailableError extends Error {
  constructor(cause: unknown) {
    super('state store unavailable', { cause });
    this.name = 'StateUnavailableError';
  }
}

export interface StateStore {
  /**
   * One atomic round trip: blocks, replay, rate limit and score read.
   * Order matters: a replay is detected before the request is counted, so a
   * replayed proof never consumes the victim's quota.
   * @throws StateUnavailableError
   */
  checkAndRecord(input: StateCheckInput): Promise<StateCheckResult>;
}
