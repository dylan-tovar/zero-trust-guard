import 'server-only';
import { env } from '../env.ts';
import type { Allowlist, AuditRecord, Block, BlockKind, ChainReport, Incident, IncidentAction, Page, Policy, PolicyContent } from './types.ts';

/**
 * The engine could not do what was asked. `message` is written here, never copied from the engine's answer
 * or from a network error: those can hold addresses, paths and the key itself, and this message reaches the screen.
 */
export class EngineError extends Error {
  readonly kind: 'unauthorized' | 'not_found' | 'conflict' | 'invalid' | 'unavailable';
  readonly status: number;
  /** For `invalid`: the engine's own list of what is wrong with a policy. */
  readonly problems: readonly string[];
  /** For a stale policy: the version that is active now. */
  readonly activeVersion: number | undefined;

  constructor(kind: EngineError['kind'], status: number, message: string, extra: { problems?: readonly string[]; activeVersion?: number } = {}) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.problems = extra.problems ?? [];
    this.activeVersion = extra.activeVersion;
  }
}

const TIMEOUT_MS = 8_000;
// The audit verification reads the whole chain.
const VERIFY_TIMEOUT_MS = 60_000;

const MESSAGES: Record<EngineError['kind'], string> = {
  unauthorized: 'The engine refused the console’s key. Check CONSOLE_KEY on both sides.',
  not_found: 'The engine has no record of that.',
  conflict: 'The engine refused the change because of the current state.',
  invalid: 'The engine refused the request as invalid.',
  unavailable: 'The risk engine did not answer. Try again in a moment.',
};

function kindOf(status: number): EngineError['kind'] {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status >= 400 && status < 500) return 'invalid';
  return 'unavailable';
}

async function call<T>(method: string, path: string, options: { query?: Record<string, string | number | undefined>; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const url = new URL(path, `${env().ENGINE_URL}/`);
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') url.searchParams.set(name, String(value));
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${env().CONSOLE_KEY}`,
        accept: 'application/json',
        ...(options.body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
    });
  } catch {
    throw new EngineError('unavailable', 0, MESSAGES.unavailable);
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown; problems?: unknown; activeVersion?: unknown; message?: unknown } | null;
    const kind = kindOf(response.status);
    const problems = Array.isArray(body?.problems) ? body.problems.filter((p): p is string => typeof p === 'string').slice(0, 50) : [];
    const activeVersion = typeof body?.activeVersion === 'number' ? body.activeVersion : undefined;
    // The engine's wording for a refused request is written for operators ("already blocked"), so it is safe to pass on, shortened.
    const detail = kind === 'conflict' || kind === 'invalid' ? safeText(body?.message) : undefined;
    throw new EngineError(kind, response.status, detail ? `${MESSAGES[kind]} ${detail}` : MESSAGES[kind], { problems, activeVersion });
  }
  return (await response.json()) as T;
}

/** The engine's own explanation, only when it is plain short text. */
function safeText(value: unknown): string | undefined {
  const text = Array.isArray(value) ? value.filter((v) => typeof v === 'string').join('; ') : value;
  if (typeof text !== 'string' || text.length === 0 || text.length > 300) return undefined;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || text[i] === '<' || text[i] === '>') return undefined;
  }
  return text;
}

export interface Actor {
  /** The signed-in operator, from the session, never from a form. */
  operator: string;
  reason: string;
}

/** One URL path segment from user input. `encodeURIComponent` leaves `.` and `..`, which a URL would collapse into another route. */
function enc(segment: string): string {
  if (segment === '.' || segment === '..') throw new EngineError('invalid', 400, MESSAGES.invalid);
  return encodeURIComponent(segment);
}

export const engine = {
  incidents: (filter: { sid?: string; ip?: string; action?: IncidentAction; from?: string; to?: string; before?: number; limit?: number } = {}) =>
    call<Page<Incident>>('GET', '/internal/incidents', { query: filter }),
  incident: (id: number) => call<Incident>('GET', `/internal/incidents/${id}`),

  blocks: (filter: { kind?: BlockKind; before?: number; limit?: number } = {}) => call<Page<Block>>('GET', '/internal/blocks', { query: filter }),
  block: (target: { kind: BlockKind; value: string; ttlSeconds?: number }, actor: Actor) =>
    call<Block>('POST', '/internal/blocks', { body: { ...target, ...actor } }),
  unblock: (target: { kind: BlockKind; value: string }, actor: Actor) =>
    call<{ released: true }>('DELETE', `/internal/blocks/${enc(target.kind)}/${enc(target.value)}`, { body: actor }),

  allowlist: () => call<Allowlist>('GET', '/internal/allowlist'),
  allow: (ip: string, actor: Actor) => call<Allowlist>('POST', '/internal/allowlist', { body: { ip, ...actor } }),
  disallow: (ip: string, actor: Actor) => call<Allowlist>('DELETE', `/internal/allowlist/${enc(ip)}`, { body: actor }),

  policies: (filter: { before?: number; limit?: number } = {}) => call<Page<Policy>>('GET', '/internal/policies', { query: filter }),
  publishPolicy: (content: PolicyContent, baseVersion: number, actor: Actor) =>
    call<Policy>('POST', '/internal/policies', { body: { ...content, baseVersion, ...actor } }),

  audit: (filter: { action?: string; actor?: string; before?: number; limit?: number } = {}) => call<Page<AuditRecord>>('GET', '/internal/audit', { query: filter }),
  verifyAudit: (actor: Actor) => call<ChainReport>('POST', '/internal/audit/verify', { body: actor, timeoutMs: VERIFY_TIMEOUT_MS }),
};
