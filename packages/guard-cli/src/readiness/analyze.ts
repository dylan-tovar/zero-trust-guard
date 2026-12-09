import type { ParsedCounters, RouteStats } from './format.js';

export type { Counters } from './format.js';

export type Status = 'ready' | 'not-yet' | 'unknown';

export interface Blocker {
  readonly route: string;
  readonly kind: string;
  /** Requests that the next mode would reject. */
  readonly count: number;
  /** `count` over the route's requests. */
  readonly share: number;
  readonly reason: string;
}

export interface Verdict {
  readonly status: Status;
  readonly summary: string;
  readonly blockers: readonly Blocker[];
  /** What the verdict cannot know. */
  readonly caveat?: string;
}

export interface ReadinessReport {
  readonly hours: number;
  readonly totalRequests: number;
  readonly currentMode?: string;
  readonly routes: readonly RouteStats[];
  readonly rateLimit: Verdict;
  readonly full: Verdict;
}

/** Below this, the sample says nothing. */
export const MIN_REQUESTS = 100;
/** A route with fewer requests than this is too small to block a decision. */
const MIN_ROUTE_REQUESTS = 20;
/** A route is a blocker when the next mode would reject at least this share of its requests. */
const BLOCKER_SHARE = 0.01;

const pct = (share: number) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

export function analyze(data: ParsedCounters, options: { hours: number }): ReadinessReport {
  const currentMode = Object.entries(data.modes).sort((a, b) => b[1] - a[1])[0]?.[0];
  const notEnough = `Not enough traffic yet: ${data.totalRequests} requests in the last ${options.hours} h, at least ${MIN_REQUESTS} are needed. Keep running and check again.`;

  return {
    hours: options.hours,
    totalRequests: data.totalRequests,
    currentMode,
    routes: data.routes,
    rateLimit: rateLimitVerdict(data, currentMode, notEnough),
    full: fullVerdict(data, currentMode, notEnough),
  };
}

function rateLimitVerdict(data: ParsedCounters, mode: string | undefined, notEnough: string): Verdict {
  if (mode === 'rate-limit' || mode === 'full') {
    return { status: 'ready', summary: 'Already enforcing blocks and rate limits.', blockers: [] };
  }
  if (data.totalRequests < MIN_REQUESTS) return { status: 'unknown', summary: notEnough, blockers: [] };

  const blockers: Blocker[] = [];
  for (const route of data.routes) {
    if (route.requests < MIN_ROUTE_REQUESTS) continue;
    const reasons = (['rate_limited', 'blocked'] as const).filter((reason) => (route.would[reason] ?? 0) > 0);
    const count = sum(reasons.map((reason) => route.would[reason] ?? 0));
    if (count / route.requests >= BLOCKER_SHARE) blockers.push({ route: route.route, kind: route.kind, count, share: count / route.requests, reason: reasons.join(', ') });
  }
  return blockers.length === 0
    ? { status: 'ready', summary: `Safe to move to rate-limit: no route would have ${pct(BLOCKER_SHARE)} or more of its requests limited or blocked.`, blockers }
    : { status: 'not-yet', summary: `Not yet: ${blockers.length} route${blockers.length === 1 ? '' : 's'} would limit or block ${pct(BLOCKER_SHARE)} or more of their requests.`, blockers };
}

function fullVerdict(data: ParsedCounters, mode: string | undefined, notEnough: string): Verdict {
  if (mode === 'full') return { status: 'ready', summary: 'Already in full mode.', blockers: [] };
  if (data.totalRequests < MIN_REQUESTS) return { status: 'unknown', summary: notEnough, blockers: [] };

  const protectedRoutes = data.routes.filter((route) => route.kind !== 'public');
  const protectedRequests = sum(protectedRoutes.map((route) => route.requests));
  if (protectedRequests < MIN_REQUESTS) {
    return { status: 'unknown', summary: `Only ${protectedRequests} requests reached routes that full mode protects; there is not enough to judge.`, blockers: [] };
  }

  const blockers: Blocker[] = [];
  for (const route of protectedRoutes) {
    if (route.requests < MIN_ROUTE_REQUESTS) continue;
    const notDpop = route.requests - (route.schemes['dpop'] ?? 0);
    if (notDpop / route.requests >= BLOCKER_SHARE) blockers.push({ route: route.route, kind: route.kind, count: notDpop, share: notDpop / route.requests, reason: 'not DPoP' });
    const lowScore = route.would['low_score'] ?? 0;
    if (lowScore / route.requests >= BLOCKER_SHARE) blockers.push({ route: route.route, kind: route.kind, count: lowScore, share: lowScore / route.requests, reason: 'low_score' });
  }
  const caveat = 'An estimate: it reads the Authorization header. Tokens and proofs are not verified until full mode runs, so test your clients against full on a staging copy first.';
  return blockers.length === 0
    ? { status: 'ready', summary: 'Looks ready for full: the protected routes are called with the DPoP scheme.', blockers, caveat }
    : { status: 'not-yet', summary: `Not yet: clients would be rejected on ${new Set(blockers.map((b) => b.route)).size} route${new Set(blockers.map((b) => b.route)).size === 1 ? '' : 's'}.`, blockers, caveat };
}
