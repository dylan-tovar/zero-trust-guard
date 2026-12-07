import { MIN_TRUST_SCORE_KEY, PUBLIC_KEY } from './decorators';

/**
 * - `public`: `@Public()`; fail-open when state cannot be verified.
 * - `sensitive`: `@MinTrustScore(n)` with n > 0; fail-closed.
 * - `low-risk`: authenticated route without decorators.
 */
export type RouteKind = 'public' | 'sensitive' | 'low-risk';

export interface RoutePolicy {
  readonly kind: RouteKind;
  readonly minScore: number;
}

/** Same shape as `Reflector.getAllAndOverride`, so the guard can pass it directly. */
export type MetadataResolver = (key: string, targets: unknown[]) => unknown;

export function resolveRoutePolicy(resolve: MetadataResolver, targets: unknown[]): RoutePolicy {
  if (resolve(PUBLIC_KEY, targets) === true) return { kind: 'public', minScore: 0 };
  const minScore = resolve(MIN_TRUST_SCORE_KEY, targets);
  if (typeof minScore === 'number' && minScore > 0) return { kind: 'sensitive', minScore };
  return { kind: 'low-risk', minScore: 0 };
}
