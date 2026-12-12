import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { Logger } from '@nestjs/common';
import { REASON_STATUS } from '../domain/reasons';
import type { EventSink, GuardEventRecord } from '../ports/event-sink';

export interface NdjsonSinkOptions {
  /** The engine's base URL; events go to `<url>/v1/events`. */
  readonly url: string;
  readonly apiKey: string;
  /** Events kept while the engine is slow or away. Beyond this the oldest are dropped and counted. Default 1000. */
  readonly maxBuffer?: number;
  /** Events per request. Default 100. */
  readonly batchSize?: number;
  readonly flushIntervalMs?: number;
  readonly timeoutMs?: number;
  /** How long `close()` may spend trying to deliver what is left. Default 3000. */
  readonly closeTimeoutMs?: number;
  /** Injectable for tests. */
  readonly fetch?: typeof fetch;
}

export interface NdjsonSinkStats {
  /** Delivered to the engine. */
  readonly sent: number;
  /** Lost for good: the buffer overflowed, or the engine refused them. */
  readonly dropped: number;
  /** Requests that did not succeed (each is retried unless the engine refused them). */
  readonly failedBatches: number;
  /** Waiting to be sent. */
  readonly buffered: number;
}

const ID = /^[A-Za-z0-9_.-]{1,128}$/;
/** What the engine accepts as a user id: up to 256 characters, no control characters or unpaired surrogates. */
const SUBJECT = /^[^\p{Cc}\p{Cs}]{1,256}$/u;
const MAX_BACKOFF_MS = 30_000;
const REPORT_EVERY_MS = 60_000;

/** An answer worth trying again: the engine is busy or briefly unwell. Any other refusal will not change. */
const isTransient = (status: number) => status === 408 || status === 429 || status >= 500;

/**
 * Sends the SDK's events to the risk engine as NDJSON (TEL-01). It never sits
 * in a request's way: `emit` only queues. If the engine is slow or gone, the
 * API keeps working, the buffer stays bounded, and every event that is lost is counted.
 */
export class NdjsonEventSink implements EventSink {
  private readonly logger = new Logger('ZeroTrustEvents');
  private readonly endpoint: string;
  private readonly send: typeof fetch;
  private readonly maxBuffer: number;
  private readonly batchSize: number;
  private readonly timeoutMs: number;
  private readonly closeTimeoutMs: number;
  private readonly flushIntervalMs: number;

  private readonly lines: string[] = [];
  private sent = 0;
  private dropped = 0;
  private failedBatches = 0;
  private failures = 0;
  private retryAt = 0;
  private flushing?: Promise<void>;
  /** Events taken out of the buffer for a request that has not answered yet. */
  private inFlight = 0;
  private closed = false;
  private timer?: NodeJS.Timeout;
  private reportedDropped = 0;
  private lastReport = 0;
  private warnedSid = false;
  private warnedSub = false;

  constructor(private readonly options: NdjsonSinkOptions) {
    this.endpoint = `${options.url.replace(/\/+$/, '')}/v1/events`;
    this.send = options.fetch ?? fetch;
    this.maxBuffer = options.maxBuffer ?? 1000;
    this.batchSize = options.batchSize ?? 100;
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.closeTimeoutMs = options.closeTimeoutMs ?? 3000;
    this.flushIntervalMs = options.flushIntervalMs ?? 1000;
  }

  /** Starts the periodic flush. The timer never keeps the process alive. */
  start(): this {
    this.timer = setInterval(() => void this.flush(), this.flushIntervalMs);
    this.timer.unref();
    return this;
  }

  emit(record: GuardEventRecord): void {
    this.lines.push(JSON.stringify(this.toWire(record)));
    if (this.lines.length > this.maxBuffer) {
      this.lines.shift();
      this.dropped += 1;
    }
    if (this.lines.length >= this.batchSize) void this.flush();
  }

  stats(): NdjsonSinkStats {
    return { sent: this.sent, dropped: this.dropped, failedBatches: this.failedBatches, buffered: this.lines.length };
  }

  /** Sends what is buffered, one batch at a time. Never rejects. Calls made while a flush runs share it. */
  flush(): Promise<void> {
    this.flushing ??= this.drain().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  /** Stops the timer and makes one last bounded attempt; what cannot be delivered is counted as lost. */
  async close(): Promise<void> {
    clearInterval(this.timer);
    this.retryAt = 0;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.closeTimeoutMs);
    });
    await Promise.race([this.flush(), timeout]);
    clearTimeout(timer);
    // Whatever is still here, or still on its way with no answer, is lost. A late answer is ignored.
    this.closed = true;
    this.dropped += this.lines.length + this.inFlight;
    this.lines.length = 0;
    this.inFlight = 0;
    this.report();
  }

  private async drain(): Promise<void> {
    while (this.lines.length > 0 && Date.now() >= this.retryAt) {
      // Taken out of the buffer first, so events queued meanwhile cannot shift what is being sent.
      const batch = this.lines.splice(0, this.batchSize);
      this.inFlight = batch.length;
      const outcome = await this.post(batch);
      if (this.closed) return;
      this.inFlight = 0;
      if (outcome === 'sent') {
        this.sent += batch.length;
        this.failures = 0;
        continue;
      }
      this.failedBatches += 1;
      if (outcome === 'refused') {
        this.dropped += batch.length;
      } else {
        // Back to the front, and the oldest overflow is dropped like in `emit`.
        this.lines.unshift(...batch);
        for (let over = this.lines.length - this.maxBuffer; over > 0; over -= 1) {
          this.lines.shift();
          this.dropped += 1;
        }
        this.failures += 1;
        this.retryAt = Date.now() + Math.min(1000 * 2 ** (this.failures - 1), MAX_BACKOFF_MS);
      }
      break;
    }
    this.report();
  }

  private async post(batch: string[]): Promise<'sent' | 'retry' | 'refused'> {
    try {
      const res = await this.send(this.endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.options.apiKey}`, 'content-type': 'application/x-ndjson' },
        body: batch.join('\n'),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.ok) return 'sent';
      return isTransient(res.status) ? 'retry' : 'refused';
    } catch {
      return 'retry';
    }
  }

  /** Tells the operator about losses, at most once a minute and never with event contents. */
  private report(): void {
    const now = Date.now();
    if (this.dropped === this.reportedDropped || now - this.lastReport < REPORT_EVERY_MS) return;
    this.logger.warn(`${this.dropped - this.reportedDropped} events for the risk engine were lost (${this.dropped} in total)`);
    this.reportedDropped = this.dropped;
    this.lastReport = now;
  }

  /** The engine's wire format. Only fields it understands, and nothing that could carry a secret. */
  private toWire(r: GuardEventRecord): Record<string, unknown> {
    const reason = r.reason ?? r.would_reject_reason;
    // The engine keys its state by session id and accepts a restricted alphabet; say so once instead of losing events silently.
    let sid = r.sid;
    if (sid !== undefined && !ID.test(sid)) {
      if (!this.warnedSid) {
        this.warnedSid = true;
        this.logger.warn('a session id has characters the risk engine does not accept (letters, digits, "_", "." and "-"); its events are sent without a session');
      }
      sid = undefined;
    }
    let sub = r.sub;
    if (sub !== undefined && !SUBJECT.test(sub)) {
      if (!this.warnedSub) {
        this.warnedSub = true;
        this.logger.warn('a user id is empty, longer than 256 characters or has invalid characters; the risk engine cannot remember that user');
      }
      sub = undefined;
    }
    return {
      eventId: r.eventId ?? randomUUID(),
      ts: r.ts,
      ...(sid !== undefined && { sid }),
      ...(sub !== undefined && { sub }),
      ...(r.ip !== undefined && isIP(r.ip) !== 0 && { ip: r.ip }),
      ...(r.userAgent !== undefined && { userAgent: r.userAgent }),
      method: r.method,
      ...(r.route !== undefined && { route: r.route }),
      path: r.path,
      ...(r.resource !== undefined && { resource: r.resource }),
      ...(r.route_kind === 'sensitive' && { sensitive: true }),
      ...(r.login === true && { login: true }),
      ...(r.account !== undefined && { account: r.account }),
      // Without the real status (not Express), the best answer is the one the SDK itself gave.
      status: r.status ?? (r.decision === 'reject' && r.reason ? REASON_STATUS[r.reason] : 200),
      ...(reason !== undefined && { reason }),
      ...(r.jkt !== undefined && { jkt: r.jkt }),
      ...(r.latencyMs !== undefined && { latencyMs: r.latencyMs }),
      mode: r.mode,
      ...(r.sdkVersion !== undefined && { sdkVersion: r.sdkVersion }),
    };
  }
}
