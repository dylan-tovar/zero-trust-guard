import chalk from 'chalk';
import { Redis } from 'ioredis';
import { analyze, type Blocker, type ReadinessReport, type Status, type Verdict } from '../readiness/analyze.js';
import { bucketKeys, parseCounters, type Counters } from '../readiness/format.js';
import { bar, header, sym } from '../ui.js';

export interface ReadinessOptions {
  readonly redisUrl: string;
  /** The guard's `redis.keyPrefix`. */
  readonly prefix: string;
  readonly hours: number;
  readonly json: boolean;
}

export interface ReadinessDeps {
  readonly log: (line: string) => void;
  readonly error: (line: string) => void;
  readonly now: () => Date;
  /** Sums the given hourly buckets into one set of counters. */
  readonly readCounters: (keys: readonly string[]) => Promise<Counters>;
}

export function defaultReadinessDeps(redisUrl: string): ReadinessDeps {
  return {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
    now: () => new Date(),
    readCounters: async (keys) => {
      const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 0, connectTimeout: 3000, retryStrategy: () => null });
      redis.on('error', () => undefined);
      try {
        await redis.connect();
        const pipeline = redis.pipeline();
        for (const key of keys) pipeline.hgetall(key);
        const replies = (await pipeline.exec()) ?? [];
        const merged: Record<string, number> = {};
        for (const [error, hash] of replies) {
          if (error) throw error;
          for (const [field, value] of Object.entries((hash ?? {}) as Record<string, string>)) merged[field] = (merged[field] ?? 0) + Number(value);
        }
        return merged;
      } finally {
        redis.disconnect();
      }
    },
  };
}

const MAX_HOURS = 24 * 30;
const STATUS_LABEL: Record<Status, string> = { ready: 'READY', 'not-yet': 'NOT YET', unknown: 'UNKNOWN' };
const STATUS_BADGE: Record<Status, (text: string) => string> = {
  ready: (text) => chalk.bgGreen.black.bold(text),
  'not-yet': (text) => chalk.bgRed.white.bold(text),
  unknown: (text) => chalk.bgYellow.black.bold(text),
};

export async function runReadiness(options: ReadinessOptions, deps: ReadinessDeps): Promise<number> {
  if (!Number.isInteger(options.hours) || options.hours < 1 || options.hours > MAX_HOURS) {
    deps.error(`${sym.fail} --hours must be a whole number between 1 and ${MAX_HOURS}.`);
    return 1;
  }

  let report: ReadinessReport;
  try {
    const counters = await deps.readCounters(bucketKeys(options.prefix, deps.now(), options.hours));
    report = analyze(parseCounters(counters), { hours: options.hours });
  } catch {
    deps.error(`${sym.fail} Could not read Redis at ${describe(options.redisUrl)}. Is it running, and is this the Redis your guard uses?`);
    return 1;
  }

  if (options.json) {
    deps.log(JSON.stringify(report, null, 2));
    return 0;
  }
  for (const line of header('readiness')) deps.log(line);
  if (report.totalRequests === 0) {
    deps.log(`  ${sym.warn} No readiness data found with the key prefix "${options.prefix}" in the last ${options.hours} h.`);
    deps.log(chalk.dim('    Check that the guard runs against this Redis (--redis-url) and uses the same redis.keyPrefix (--prefix),'));
    deps.log(chalk.dim('    that it is the SDK version that records readiness, and that it has served traffic since.'));
    deps.log('');
    return 0;
  }

  deps.log(`  ${chalk.bold(report.totalRequests.toLocaleString('en-US'))} requests in the last ${report.hours} h${report.currentMode ? `, running in ${chalk.bold(report.currentMode)}` : ''}`);
  deps.log('');
  printVerdict('rate-limit', report.rateLimit, deps);
  printVerdict('full', report.full, deps);
  return 0;
}

function printVerdict(name: string, verdict: Verdict, deps: ReadinessDeps): void {
  deps.log(`  ${STATUS_BADGE[verdict.status](` ${STATUS_LABEL[verdict.status]} `)}  ${chalk.bold(name)}`);
  deps.log(`  ${chalk.dim('│')} ${verdict.summary}`);
  const shown = verdict.blockers.slice(0, 10);
  const width = Math.max(0, ...shown.map((b) => b.route.length));
  for (const blocker of shown) deps.log(`  ${chalk.dim('│')}   ${line(blocker, width)}`);
  if (verdict.blockers.length > 10) deps.log(`  ${chalk.dim('│')}   ${chalk.dim(`... and ${verdict.blockers.length - 10} more (use --json for all)`)}`);
  if (verdict.caveat && verdict.status !== 'unknown') deps.log(`  ${chalk.dim('│')} ${chalk.dim(verdict.caveat)}`);
  deps.log('');
}

function line(b: Blocker, routeWidth: number): string {
  const share = `${(b.share * 100).toFixed(b.share < 0.1 ? 1 : 0)}%`;
  return `${b.route.padEnd(routeWidth)}  ${bar(b.share)} ${share.padStart(5)}  ${chalk.dim(`${b.count} requests`)}  ${b.reason}`;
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
