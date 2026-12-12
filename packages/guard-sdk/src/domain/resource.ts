import { createHash } from 'node:crypto';

/**
 * Identity of what a request asked for when the query string is part of it, so `/orders?id=1` and `/orders?id=2`
 * are not the same resource to the risk engine. It is a short hash of the path and the sorted query: the engine
 * only compares it, and the query itself (which may carry secrets) never leaves the process.
 * Returns `undefined` without a query: the path alone already identifies the resource.
 */
export function resourceOf(path: string, url: string): string | undefined {
  const start = url.indexOf('?');
  if (start === -1) return undefined;
  const hash = url.indexOf('#', start);
  const query = url.slice(start + 1, hash === -1 ? undefined : hash);
  if (query.length === 0) return undefined;
  const params = new URLSearchParams(query);
  params.sort();
  return createHash('sha256').update(`${path}?${params.toString()}`).digest('hex').slice(0, 16);
}
