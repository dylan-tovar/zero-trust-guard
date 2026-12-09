/**
 * Reads the counters the SDK's readiness sink writes. The layout is defined in the SDK
 * (`packages/guard-sdk/src/adapters/readiness-format.ts`); a test writes with the SDK and reads here, so a
 * change on one side fails on the other.
 */
export type Counters = Readonly<Record<string, number>>;

export interface RouteStats {
  readonly kind: string;
  readonly route: string;
  readonly requests: number;
  /** Let through, but a stricter mode would reject. By reason. */
  readonly would: Readonly<Record<string, number>>;
  /** Actually rejected. By reason. */
  readonly rejected: Readonly<Record<string, number>>;
  readonly degraded: number;
  /** By Authorization scheme: dpop, bearer, none, other. */
  readonly schemes: Readonly<Record<string, number>>;
}

export interface ParsedCounters {
  readonly totalRequests: number;
  readonly modes: Readonly<Record<string, number>>;
  readonly routes: readonly RouteStats[];
}

/** The hourly buckets of the last `hours` hours, newest first. */
export function bucketKeys(keyPrefix: string, now: Date, hours: number): string[] {
  return Array.from({ length: hours }, (_, i) => {
    const iso = new Date(now.getTime() - i * 3_600_000).toISOString();
    return `${keyPrefix}readiness:${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}`;
  });
}

interface MutableRoute {
  kind: string;
  route: string;
  requests: number;
  would: Record<string, number>;
  rejected: Record<string, number>;
  degraded: number;
  schemes: Record<string, number>;
}

export function parseCounters(counters: Counters): ParsedCounters {
  const routes = new Map<string, MutableRoute>();
  const modes: Record<string, number> = {};
  const routeOf = (kind: string, route: string): MutableRoute => {
    const key = `${kind}|${route}`;
    let entry = routes.get(key);
    if (!entry) routes.set(key, (entry = { kind, route, requests: 0, would: {}, rejected: {}, degraded: 0, schemes: {} }));
    return entry;
  };

  for (const [field, value] of Object.entries(counters)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const [type, a, b, c] = field.split('|');
    if (type === 'mode' && a) modes[a] = (modes[a] ?? 0) + value;
    else if (type === 'req' && a && b) routeOf(a, b).requests += value;
    else if (type === 'would' && a && b && c) routeOf(a, b).would[c] = (routeOf(a, b).would[c] ?? 0) + value;
    else if (type === 'rej' && a && b && c) routeOf(a, b).rejected[c] = (routeOf(a, b).rejected[c] ?? 0) + value;
    else if (type === 'deg' && a && b) routeOf(a, b).degraded += value;
    else if (type === 'scheme' && a && b && c) routeOf(a, b).schemes[c] = (routeOf(a, b).schemes[c] ?? 0) + value;
  }

  const list = [...routes.values()].sort((x, y) => y.requests - x.requests || x.route.localeCompare(y.route));
  return { totalRequests: list.reduce((sum, r) => sum + r.requests, 0), modes, routes: list };
}
