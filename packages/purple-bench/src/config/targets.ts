/** Thrown before any byte leaves the machine. */
export class TargetNotAllowedError extends Error {
  constructor(target: string, allowed: readonly string[]) {
    super(`target not allowed: ${target} (allowed origins: ${allowed.join(', ')})`);
    this.name = 'TargetNotAllowedError';
  }
}

/**
 * The bench only talks to this project's own services. The whole origin must
 * match: scheme, host and port. Names are not resolved or normalised, so
 * `127.0.0.1` is not `localhost` unless both are listed.
 */
export function assertAllowedTarget(url: string, allowed: readonly string[]): void {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  const ok =
    parsed !== undefined &&
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    parsed.username === '' &&
    parsed.password === '' &&
    allowed.includes(parsed.origin);
  if (!ok) throw new TargetNotAllowedError(url, allowed);
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The only `fetch` the bench uses: checks every target and never follows a redirect. */
export function guardedFetch(allowed: readonly string[]): Fetch {
  return async (url, init) => {
    assertAllowedTarget(url, allowed);
    return fetch(url, { ...init, redirect: 'manual' });
  };
}
