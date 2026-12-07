/**
 * - `public`: `@Public()`; credentials are skipped, state failures fail open.
 * - `sensitive`: `@MinTrustScore(n)` with n > 0; fails closed.
 * - `low-risk`: authenticated route without decorators.
 */
export type RouteKind = 'public' | 'sensitive' | 'low-risk';

export interface RoutePolicy {
  readonly kind: RouteKind;
  readonly minScore: number;
}
