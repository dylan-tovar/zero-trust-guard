import { isIP } from 'node:net';

export type SdkMode = 'observe' | 'rate-limit' | 'full';

/**
 * One request as the SDK reports it. It never carries tokens, DPoP proofs or
 * passwords, and this type has no field that could hold them.
 */
export interface GuardEvent {
  readonly eventId: string;
  /** The SDK's clock. Informational: windows run on the engine's clock. */
  readonly ts: string;
  /** Absent when the request did not pass authentication. */
  readonly sid?: string;
  /** The user of the session, when the SDK verified the token. */
  readonly sub?: string;
  readonly ip?: string;
  readonly userAgent?: string;
  readonly method: string;
  /** Route template, e.g. `/orders/:id`. */
  readonly route?: string;
  /** Real path, e.g. `/orders/42`. */
  readonly path: string;
  /**
   * Identity of the resource when the query string is part of it: an opaque hash of the path and the sorted query,
   * never the query itself. Absent when the request had no query; the rules then use `path`.
   */
  readonly resource?: string;
  /** The request went to a route the application marked sensitive (`@MinTrustScore`): admin, transfers. */
  readonly sensitive?: boolean;
  /** The request was a sign-in attempt (`@LoginRoute()` in the SDK). The status says whether it failed. */
  readonly login?: boolean;
  /** Opaque hash of who tried to sign in. Never the account itself. */
  readonly account?: string;
  readonly status: number;
  /** Reason code from the SDK, e.g. `replay` or `not_owner`. */
  readonly reason?: string;
  /** Thumbprint of the DPoP key, when there is one. */
  readonly jkt?: string;
  readonly latencyMs?: number;
  readonly mode?: SdkMode;
  readonly sdkVersion?: string;
}

export type ParsedEvent = { readonly ok: true; readonly event: GuardEvent } | { readonly ok: false; readonly error: string };

export const ID = /^[A-Za-z0-9_.-]{1,128}$/;
/**
 * A user id comes from the application's own tokens, so it may have spaces or accents. It only ever ends a
 * Redis key, after a fixed prefix. Control characters are refused, and so are unpaired surrogates, which
 * PostgreSQL cannot store.
 */
export const SUBJECT = /^[^\p{Cc}\p{Cs}]{1,256}$/u;
const MAX_LINE_BYTES = 16 * 1024;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Validates one NDJSON line. Unknown fields are ignored (a newer SDK may send
 * more) and never kept. The error names the field, never echoes its value.
 */
export function parseEventLine(line: string): ParsedEvent {
  if (Buffer.byteLength(line) > MAX_LINE_BYTES) return { ok: false, error: 'line is too long' };
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return { ok: false, error: 'not valid JSON' };
  }
  if (!isObject(raw)) return { ok: false, error: 'not a JSON object' };

  const str = (key: string, test: (v: string) => boolean, required: boolean): string | undefined | Error => {
    const v = raw[key];
    if (v === undefined || v === null) return required ? new Error(`${key} is required`) : undefined;
    if (typeof v !== 'string' || !test(v)) return new Error(`${key} is invalid`);
    return v;
  };

  const eventId = str('eventId', (v) => ID.test(v), true);
  const ts = str('ts', (v) => !Number.isNaN(Date.parse(v)), true);
  const sid = str('sid', (v) => ID.test(v), false);
  const sub = str('sub', (v) => SUBJECT.test(v), false);
  const ip = str('ip', (v) => isIP(v) !== 0, false);
  const method = str('method', (v) => /^[A-Z]{3,10}$/.test(v), true);
  const route = str('route', (v) => v.length <= 2048, false);
  const path = str('path', (v) => v.startsWith('/') && v.length <= 2048, true);
  const resource = str('resource', (v) => ID.test(v), false);
  const account = str('account', (v) => ID.test(v), false);
  const reason = str('reason', (v) => /^[a-z0-9_]{1,64}$/.test(v), false);
  const jkt = str('jkt', (v) => /^[A-Za-z0-9_-]{1,128}$/.test(v), false);
  const mode = str('mode', (v) => v === 'observe' || v === 'rate-limit' || v === 'full', false);
  const sdkVersion = str('sdkVersion', (v) => /^[\w.+-]{1,32}$/.test(v), false);
  // A long user agent is common and harmless; keep a bounded prefix instead of rejecting the event.
  const userAgentRaw = raw.userAgent;
  if (userAgentRaw !== undefined && userAgentRaw !== null && typeof userAgentRaw !== 'string') {
    return { ok: false, error: 'userAgent is invalid' };
  }

  for (const value of [eventId, ts, sid, sub, ip, method, route, path, resource, account, reason, jkt, mode, sdkVersion]) {
    if (value instanceof Error) return { ok: false, error: value.message };
  }

  const status = raw.status;
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599) {
    return { ok: false, error: 'status is invalid' };
  }
  const login = raw.login;
  if (login !== undefined && login !== null && typeof login !== 'boolean') return { ok: false, error: 'login is invalid' };
  const sensitive = raw.sensitive;
  if (sensitive !== undefined && sensitive !== null && typeof sensitive !== 'boolean') return { ok: false, error: 'sensitive is invalid' };
  const latency = raw.latencyMs;
  if (latency !== undefined && latency !== null && (typeof latency !== 'number' || !Number.isFinite(latency) || latency < 0 || latency > 3_600_000)) {
    return { ok: false, error: 'latencyMs is invalid' };
  }

  return {
    ok: true,
    event: {
      eventId: eventId as string,
      ts: ts as string,
      method: method as string,
      path: path as string,
      status,
      ...(sid !== undefined && { sid: sid as string }),
      ...(sub !== undefined && { sub: sub as string }),
      ...(ip !== undefined && { ip: ip as string }),
      ...(typeof userAgentRaw === 'string' && userAgentRaw !== '' && { userAgent: userAgentRaw.slice(0, 512) }),
      ...(route !== undefined && { route: route as string }),
      ...(resource !== undefined && { resource: resource as string }),
      ...(sensitive === true && { sensitive: true }),
      ...(login === true && { login: true }),
      ...(account !== undefined && { account: account as string }),
      ...(reason !== undefined && { reason: reason as string }),
      ...(jkt !== undefined && { jkt: jkt as string }),
      ...(typeof latency === 'number' && { latencyMs: latency }),
      ...(mode !== undefined && { mode: mode as SdkMode }),
      ...(sdkVersion !== undefined && { sdkVersion: sdkVersion as string }),
    },
  };
}
