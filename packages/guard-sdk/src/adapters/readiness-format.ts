/**
 * How the readiness counters are laid out in Redis. One hash per UTC hour, `<prefix>readiness:YYYYMMDDHH`, whose
 * fields are counters. The CLI's `readiness` command reads exactly this layout, so change both together.
 *
 *   req|<kind>|<route>                       requests seen
 *   would|<kind>|<route>|<reason>            requests the current mode let through that a stricter mode would reject
 *   rej|<kind>|<route>|<reason>              requests actually rejected
 *   deg|<kind>|<route>                       requests let through only because the failure policy says fail-open
 *   scheme|<kind>|<route>|<scheme>           requests by Authorization scheme (dpop, bearer, none, other)
 *   mode|<mode>                              requests by the mode the guard was running in
 *
 * `<route>` is `METHOD /template`, or `OTHER` once too many distinct routes were seen. It never holds `|`.
 */
export const SEPARATOR = '|';
export const OVERFLOW_ROUTE = 'OTHER';
const MAX_ROUTE_LENGTH = 120;

const NUMERIC = /^\d+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_HEX = /^[0-9a-f]{16,}$/i;

/** Hour bucket for `date`, in UTC. */
export function bucketKey(keyPrefix: string, date: Date): string {
  const iso = date.toISOString(); // 2026-12-09T14:30:00.000Z
  return `${keyPrefix}readiness:${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}`;
}

/**
 * The route as a bounded label: the framework's template when there is one, else the path with ids collapsed
 * to `:id`, so `/orders/1` and `/orders/2` are one route and the number of fields cannot grow with traffic.
 */
export function routeKeyOf(method: string, template: string | undefined, path: string): string {
  const source = template ?? path;
  const normalized = source
    .split('/')
    .map((segment) => (NUMERIC.test(segment) || UUID.test(segment) || LONG_HEX.test(segment) ? ':id' : segment))
    .join('/')
    .replaceAll(SEPARATOR, '');
  return `${method.toUpperCase().replaceAll(SEPARATOR, '')} ${normalized}`.slice(0, MAX_ROUTE_LENGTH);
}
