import type { EventSink, GuardEventRecord } from '../ports/event-sink';
import { systemClock, type Clock } from '../ports/clock';
import { OVERFLOW_ROUTE, SEPARATOR, bucketKey, routeKeyOf } from './readiness-format';

/** The slice of an ioredis client the sink uses. */
export interface ReadinessRedis {
  pipeline(): {
    hincrby(key: string, field: string, by: number): unknown;
    expire(key: string, seconds: number): unknown;
    exec(): Promise<unknown>;
  };
}

export interface ReadinessSinkOptions {
  /** Same prefix as the guard's other keys. */
  readonly keyPrefix?: string;
  /** How often the counts are written. Default 5000. */
  readonly flushIntervalMs?: number;
  /** How long a bucket lives. Default 168 (a week). */
  readonly retentionHours?: number;
  /** Distinct routes counted separately; the rest are `OTHER`. Default 200. */
  readonly maxRoutes?: number;
  readonly clock?: Clock;
}

export interface ReadinessSinkStats {
  /** Events whose counts reached Redis. */
  readonly flushed: number;
  /** Events whose counts were lost because Redis failed. */
  readonly dropped: number;
}

/**
 * Counts what each route would suffer under a stricter mode, so `guard-cli readiness` can say when moving up is
 * safe. `emit` only adds to memory; the counts reach Redis in one pipeline every few seconds, outside any request.
 * If Redis is down the counts of that interval are dropped: this is a gauge, not a ledger.
 */
export class ReadinessEventSink implements EventSink {
  private readonly keyPrefix: string;
  private readonly flushIntervalMs: number;
  private readonly retentionSeconds: number;
  private readonly maxRoutes: number;
  private readonly clock: Clock;

  /** bucket key -> field -> count, for what has not been written yet. */
  private pending = new Map<string, Map<string, number>>();
  private pendingEvents = 0;
  private readonly knownRoutes = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> = Promise.resolve();
  private flushed = 0;
  private dropped = 0;

  constructor(
    private readonly redis: ReadinessRedis,
    options: ReadinessSinkOptions = {},
  ) {
    this.keyPrefix = options.keyPrefix ?? '';
    this.flushIntervalMs = options.flushIntervalMs ?? 5000;
    this.retentionSeconds = (options.retentionHours ?? 168) * 3600;
    this.maxRoutes = options.maxRoutes ?? 200;
    this.clock = options.clock ?? systemClock;
  }

  get stats(): ReadinessSinkStats {
    return { flushed: this.flushed, dropped: this.dropped };
  }

  /** Starts the periodic write. The timer never keeps the process alive. */
  start(): this {
    this.timer ??= setInterval(() => void this.flush(), this.flushIntervalMs);
    this.timer.unref();
    return this;
  }

  emit(event: GuardEventRecord): void {
    const at = Date.parse(event.ts);
    const bucket = bucketKey(this.keyPrefix, Number.isNaN(at) ? this.clock.now() : new Date(at));
    const fields = this.pending.get(bucket) ?? new Map<string, number>();
    this.pending.set(bucket, fields);
    const add = (...parts: string[]) => {
      const field = parts.join(SEPARATOR);
      fields.set(field, (fields.get(field) ?? 0) + 1);
    };

    const kind = event.route_kind;
    const route = this.boundedRoute(routeKeyOf(event.method, event.route, event.path));
    add('req', kind, route);
    if (event.would_reject && event.would_reject_reason) add('would', kind, route, event.would_reject_reason);
    if (event.decision === 'reject' && event.reason) add('rej', kind, route, event.reason);
    if (event.degraded) add('deg', kind, route);
    add('scheme', kind, route, event.auth_scheme ?? 'none');
    add('mode', event.mode);
    this.pendingEvents += 1;
  }

  /** Writes what is pending. Never rejects. Calls queue, so two flushes never overlap. */
  flush(): Promise<void> {
    this.inFlight = this.inFlight.then(() => this.write());
    return this.inFlight;
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  private boundedRoute(route: string): string {
    if (this.knownRoutes.has(route)) return route;
    if (this.knownRoutes.size >= this.maxRoutes) return OVERFLOW_ROUTE;
    this.knownRoutes.add(route);
    return route;
  }

  private async write(): Promise<void> {
    if (this.pendingEvents === 0) return;
    const batch = this.pending;
    const events = this.pendingEvents;
    this.pending = new Map();
    this.pendingEvents = 0;
    try {
      const pipeline = this.redis.pipeline();
      for (const [key, fields] of batch) {
        for (const [field, by] of fields) pipeline.hincrby(key, field, by);
        pipeline.expire(key, this.retentionSeconds);
      }
      await pipeline.exec();
      this.flushed += events;
    } catch {
      this.dropped += events;
    }
  }
}
