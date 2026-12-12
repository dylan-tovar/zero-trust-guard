import type { RoutePolicy } from '../domain/route-policy';
import { LOGIN_KEY, MIN_TRUST_SCORE_KEY, PUBLIC_KEY } from './decorators';

/** Same shape as `Reflector.getAllAndOverride`, so the guard can pass it directly. */
export type MetadataResolver = (key: string, targets: unknown[]) => unknown;

export function resolveRoutePolicy(resolve: MetadataResolver, targets: unknown[]): RoutePolicy {
  if (resolve(PUBLIC_KEY, targets) === true || resolve(LOGIN_KEY, targets) !== undefined) return { kind: 'public', minScore: 0 };
  const minScore = resolve(MIN_TRUST_SCORE_KEY, targets);
  if (typeof minScore === 'number' && minScore > 0) return { kind: 'sensitive', minScore };
  return { kind: 'low-risk', minScore: 0 };
}
