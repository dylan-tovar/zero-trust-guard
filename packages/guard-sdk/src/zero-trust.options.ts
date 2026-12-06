export type ZeroTrustMode = 'observe' | 'enforce';

export interface ZeroTrustOptions {
  /** `observe` (default) never rejects; it only reports what it would do. */
  readonly mode?: ZeroTrustMode;
}

export const ZERO_TRUST_OPTIONS = Symbol('ZERO_TRUST_OPTIONS');
