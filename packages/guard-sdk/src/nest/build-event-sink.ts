import { Logger } from '@nestjs/common';
import { FanOutEventSink } from '../adapters/fan-out-event.sink';
import { LoggerEventSink } from '../adapters/logger-event.sink';
import { NdjsonEventSink } from '../adapters/ndjson-event.sink';
import type { ResolvedOptions } from '../config/options';
import type { EventSink } from '../ports/event-sink';

const logger = new Logger('ZeroTrustModule');

/** Whether `riskEngine` points somewhere events can go. Empty values (an unset env var) simply mean "no engine". */
function usableEngine(engine: ResolvedOptions['riskEngine']): engine is NonNullable<ResolvedOptions['riskEngine']> {
  if (!engine?.url || !engine.apiKey) return false;
  try {
    const { protocol } = new URL(engine.url);
    if (protocol === 'http:' || protocol === 'https:') return true;
  } catch {
    // falls through to the warning
  }
  logger.warn('riskEngine.url is not an http(s) URL; events will not be sent to the risk engine');
  return false;
}

/** A custom sink replaces everything. Otherwise: the logger, plus the risk engine when one is configured. */
export function buildEventSink(o: ResolvedOptions): EventSink {
  if (o.eventSink) return o.eventSink;
  if (!usableEngine(o.riskEngine)) return new LoggerEventSink();
  return new FanOutEventSink([new LoggerEventSink(), new NdjsonEventSink({ url: o.riskEngine.url, apiKey: o.riskEngine.apiKey }).start()]);
}
