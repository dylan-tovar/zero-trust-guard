import type { DpopAlgorithm, ResolvedOptions, ZeroTrustMode, ZeroTrustOptions } from './options';

const MODES: readonly ZeroTrustMode[] = ['observe', 'rate-limit', 'full'];
const ALGORITHMS: readonly DpopAlgorithm[] = ['ES256', 'ES384', 'ES512', 'EdDSA', 'PS256', 'RS256'];

function fail(message: string): never {
  throw new Error(`[zero-trust] invalid configuration: ${message}`);
}

function positiveInt(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) fail(`${name} must be a positive integer`);
  return value;
}

/** Whole hours, at most 30 days: counters older than that are of no use to a readiness check. */
function boundedHours(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0 || value > 24 * 30) fail(`${name} must be a whole number of hours between 1 and 720`);
  return value;
}

function normalizeOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return fail(`publicOrigin must be an absolute http(s) origin, got "${origin}"`);
  }
  const bare = url.pathname === '/' && !url.search && !url.hash && !origin.includes('?') && !origin.includes('#');
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !bare) {
    fail(`publicOrigin must be a bare http(s) origin (no path, query or fragment), got "${origin}"`);
  }
  return url.origin;
}

/** Validates the options once, at boot, and applies defaults. Throws on any problem. */
export function validateOptions(options: ZeroTrustOptions): ResolvedOptions {
  const mode = options.mode ?? 'observe';
  if (!MODES.includes(mode)) fail(`mode must be one of ${MODES.join(', ')}`);

  if (!options.redis?.url) fail('redis.url is required');

  const algorithms = options.dpop?.algorithms ?? (['ES256'] as const);
  if (algorithms.length === 0 || algorithms.some((a) => !ALGORITHMS.includes(a))) {
    fail(`dpop.algorithms must be a non-empty subset of ${ALGORITHMS.join(', ')}`);
  }
  const iatToleranceSeconds = positiveInt(options.dpop?.iatToleranceSeconds ?? 60, 'dpop.iatToleranceSeconds');
  const jtiTtlSeconds = positiveInt(options.dpop?.jtiTtlSeconds ?? 150, 'dpop.jtiTtlSeconds');
  if (jtiTtlSeconds < iatToleranceSeconds * 2) {
    fail('dpop.jtiTtlSeconds must cover the whole iat window (at least 2 x iatToleranceSeconds)');
  }

  const limit = positiveInt(options.rate?.limit ?? 100, 'rate.limit');
  const rate = {
    limit,
    windowSeconds: positiveInt(options.rate?.windowSeconds ?? 60, 'rate.windowSeconds'),
    ipLimit: positiveInt(options.rate?.ipLimit ?? limit * 10, 'rate.ipLimit'),
  };

  const readiness =
    options.readiness === false
      ? (false as const)
      : { retentionHours: boundedHours(options.readiness?.retentionHours ?? 168, 'readiness.retentionHours') };

  const eventStream =
    options.eventStream === undefined || options.eventStream === false
      ? (false as const)
      : {
          maxLen: positiveInt(options.eventStream.maxLen ?? 10_000, 'eventStream.maxLen'),
          includeIdentifiers: options.eventStream.includeIdentifiers ?? false,
        };

  const publicOrigin = options.publicOrigin === undefined ? undefined : normalizeOrigin(options.publicOrigin);

  if (options.accessToken) {
    if (!options.accessToken.issuer) fail('accessToken.issuer must not be empty');
    if (!options.accessToken.audience) fail('accessToken.audience must not be empty');
  }

  if (mode === 'full') {
    if (!options.accessToken) fail('accessToken is required in full mode');
    if (!publicOrigin) fail('publicOrigin is required in full mode');
  }

  return {
    mode,
    redis: { url: options.redis.url, keyPrefix: options.redis.keyPrefix ?? '' },
    riskEngine: options.riskEngine,
    publicOrigin,
    sessionId: options.sessionId,
    onEngineDown: options.onEngineDown ?? 'fail-closed-sensitive',
    eventSink: options.eventSink,
    accessToken: options.accessToken,
    readiness,
    eventStream,
    rate,
    dpop: { iatToleranceSeconds, jtiTtlSeconds, algorithms },
  };
}
