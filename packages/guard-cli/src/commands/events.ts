import chalk from 'chalk';
import { Redis } from 'ioredis';

export interface EventsOptions {
  readonly redisUrl: string;
  /** The guard's `redis.keyPrefix`. */
  readonly prefix: string;
  /** Only events newer than this many minutes. */
  readonly sinceMinutes: number;
  readonly wouldReject: boolean;
  readonly reason?: string;
  /** Substring of `METHOD path`. */
  readonly route?: string;
  readonly limit: number;
  readonly json: boolean;
}

export interface EventsDeps {
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
  readonly now: () => Date;
  /** Raw stored events newer than `sinceMs`, newest first, at most `max` of them. */
  readonly readEvents: (key: string, sinceMs: number, max: number) => Promise<string[]>;
}

/** How many stored events one query looks through. The stream holds at most `eventStream.maxLen` anyway. */
const SCAN_LIMIT = 20_000;
const MAX_LIMIT = 1000;

export function defaultEventsDeps(redisUrl: string): EventsDeps {
  return {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    now: () => new Date(),
    readEvents: async (key, sinceMs, max) => {
      const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 3000, retryStrategy: () => null });
      redis.on('error', () => undefined);
      try {
        await redis.connect();
        const rows = await redis.xrevrange(key, '+', `${sinceMs}-0`, 'COUNT', max);
        return rows.map(([, fields]) => fields[fields.indexOf('e') + 1] ?? '').filter(Boolean);
      } finally {
        redis.disconnect();
      }
    },
  };
}

interface StoredEvent {
  ts: string;
  mode?: string;
  method: string;
  path: string;
  route?: string;
  decision: string;
  reason?: string;
  would_reject?: boolean;
  would_reject_reason?: string;
  auth_scheme?: string;
  status?: number;
}

export async function runEvents(options: EventsOptions, deps: EventsDeps): Promise<number> {
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIMIT) {
    deps.error(chalk.red(`--limit must be a whole number between 1 and ${MAX_LIMIT}.`));
    return 1;
  }
  if (!Number.isFinite(options.sinceMinutes) || options.sinceMinutes <= 0) {
    deps.error(chalk.red('--since must be a positive duration such as 30m, 6h or 2d.'));
    return 1;
  }

  const sinceMs = deps.now().getTime() - options.sinceMinutes * 60_000;
  let raw: string[];
  try {
    raw = await deps.readEvents(`${options.prefix}events`, sinceMs, SCAN_LIMIT);
  } catch {
    deps.error(chalk.red(`Could not read Redis at ${describe(options.redisUrl)}. Is it running, and is this the Redis your guard uses?`));
    return 1;
  }

  const matches = raw.flatMap((json) => parse(json)).filter((event) => keep(event, options));
  const shown = matches.slice(0, options.limit);

  if (options.json) {
    deps.log(JSON.stringify(shown, null, 2));
    return 0;
  }
  if (raw.length === 0) {
    deps.log(`No stored events found with the key prefix "${options.prefix}".`);
    deps.log('Turn the stream on with `eventStream: {}` in the guard options, use the same redis.keyPrefix (--prefix), and let it serve traffic.');
    return 0;
  }
  if (shown.length === 0) {
    deps.log(`${raw.length} stored events in the window, none match.`);
    return 0;
  }

  for (const e of shown) deps.log(format(e));
  deps.log(chalk.dim(`${shown.length} of ${matches.length} matching events (${raw.length} in the window), newest first.`));
  return 0;
}

function parse(json: string): StoredEvent[] {
  try {
    const value = JSON.parse(json) as StoredEvent;
    return typeof value?.path === 'string' && typeof value.ts === 'string' ? [value] : [];
  } catch {
    return [];
  }
}

function keep(e: StoredEvent, o: EventsOptions): boolean {
  if (o.wouldReject && !e.would_reject) return false;
  if (o.reason && e.would_reject_reason !== o.reason && e.reason !== o.reason) return false;
  if (o.route && !`${e.method} ${e.route ?? e.path}`.includes(o.route) && !`${e.method} ${e.path}`.includes(o.route)) return false;
  return true;
}

function format(e: StoredEvent): string {
  const verdict = e.decision === 'reject' ? chalk.red(`rejected ${e.reason ?? ''}`.trim()) : e.would_reject ? chalk.yellow(`would reject ${e.would_reject_reason ?? ''}`.trim()) : chalk.dim('allowed');
  const status = e.status === undefined ? '' : ` ${e.status}`;
  return `${e.ts}  ${`${e.method} ${e.route ?? e.path}`.padEnd(32)} ${(e.auth_scheme ?? 'none').padEnd(7)} ${verdict}${status}`;
}

/** The URL for messages, without the credentials in it. */
function describe(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return 'the given URL';
  }
}

/** `30m`, `6h`, `2d` as minutes; NaN when it is none of those. */
export function parseSince(value: string): number {
  const match = /^(\d+)([mhd])$/.exec(value.trim());
  if (!match) return Number.NaN;
  return Number(match[1]) * { m: 1, h: 60, d: 1440 }[match[2] as 'm' | 'h' | 'd'];
}
