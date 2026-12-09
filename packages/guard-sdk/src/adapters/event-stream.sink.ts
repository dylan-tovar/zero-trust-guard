import type { EventSink, GuardEventRecord } from '../ports/event-sink';

/** The slice of an ioredis client the sink uses. */
export interface EventStreamRedis {
  pipeline(): {
    xadd(key: string, ...args: Array<string | number>): unknown;
    exec(): Promise<unknown>;
  };
}

export interface EventStreamSinkOptions {
  /** Same prefix as the guard's other keys. The stream is `<keyPrefix>events`. */
  readonly keyPrefix?: string;
  /** Approximate cap on the stream length: Redis trims the oldest entries past it. Default 10000. */
  readonly maxLen?: number;
  /** Keep `ip`, `sid`, `sub`, `userAgent` and `jkt`. Default false. */
  readonly includeIdentifiers?: boolean;
  /** How often the buffered events are written. Default 2000. */
  readonly flushIntervalMs?: number;
  /** Events held in memory while Redis is slow or down; past it the newest are dropped. Default 5000. */
  readonly maxBuffered?: number;
}

export interface EventStreamSinkStats {
  readonly written: number;
  /** Events lost because Redis failed or the buffer was full. */
  readonly dropped: number;
}

export const eventStreamKey = (keyPrefix: string): string => `${keyPrefix}events`;

const IDENTIFIERS = ['ip', 'sid', 'sub', 'userAgent', 'jkt'] as const;

/** The record as stored: the same fields the SDK reports, minus the ones that identify a person unless asked for. */
export function serializeEvent(event: GuardEventRecord, includeIdentifiers: boolean): string {
  if (includeIdentifiers) return JSON.stringify(event);
  const stored: Record<string, unknown> = { ...event };
  for (const field of IDENTIFIERS) delete stored[field];
  return JSON.stringify(stored);
}

/**
 * Keeps the last events in a capped Redis Stream so they can be queried later (`guard-cli events`). `emit` only
 * buffers in memory; one pipeline writes the batch every few seconds, outside any request. If Redis is down the
 * batch is dropped: this is a window onto recent traffic, not an audit log.
 */
export class EventStreamSink implements EventSink {
  private readonly key: string;
  private readonly maxLen: number;
  private readonly includeIdentifiers: boolean;
  private readonly flushIntervalMs: number;
  private readonly maxBuffered: number;

  private buffer: string[] = [];
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> = Promise.resolve();
  private written = 0;
  private dropped = 0;

  constructor(
    private readonly redis: EventStreamRedis,
    options: EventStreamSinkOptions = {},
  ) {
    this.key = eventStreamKey(options.keyPrefix ?? '');
    this.maxLen = options.maxLen ?? 10_000;
    this.includeIdentifiers = options.includeIdentifiers ?? false;
    this.flushIntervalMs = options.flushIntervalMs ?? 2000;
    this.maxBuffered = options.maxBuffered ?? 5000;
  }

  get stats(): EventStreamSinkStats {
    return { written: this.written, dropped: this.dropped };
  }

  /** Starts the periodic write. The timer never keeps the process alive. */
  start(): this {
    this.timer ??= setInterval(() => void this.flush(), this.flushIntervalMs);
    this.timer.unref();
    return this;
  }

  emit(event: GuardEventRecord): void {
    if (this.buffer.length >= this.maxBuffered) {
      this.dropped += 1;
      return;
    }
    this.buffer.push(serializeEvent(event, this.includeIdentifiers));
  }

  /** Writes what is buffered. Never rejects. Calls queue, so two flushes never overlap. */
  flush(): Promise<void> {
    this.inFlight = this.inFlight.then(() => this.write());
    return this.inFlight;
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  private async write(): Promise<void> {
    if (this.buffer.length === 0) return;
    const batch = this.buffer;
    this.buffer = [];
    try {
      const pipeline = this.redis.pipeline();
      for (const json of batch) pipeline.xadd(this.key, 'MAXLEN', '~', this.maxLen, '*', 'e', json);
      const replies = (await pipeline.exec()) as Array<[Error | null, unknown]> | null;
      const failed = (replies ?? []).filter(([error]) => error).length;
      this.written += batch.length - failed;
      this.dropped += failed;
    } catch {
      this.dropped += batch.length;
    }
  }
}
