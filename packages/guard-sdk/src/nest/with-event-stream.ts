import { EventStreamSink, type EventStreamRedis } from '../adapters/event-stream.sink';
import { FanOutEventSink } from '../adapters/fan-out-event.sink';
import type { ResolvedOptions } from '../config/options';
import type { EventSink } from '../ports/event-sink';

/** Adds the capped Redis Stream next to whatever sink is in use. Off unless `eventStream` is set. */
export function withEventStream(base: EventSink, redis: EventStreamRedis, o: ResolvedOptions): EventSink {
  if (o.eventStream === false) return base;
  const stream = new EventStreamSink(redis, { keyPrefix: o.redis.keyPrefix, maxLen: o.eventStream.maxLen, includeIdentifiers: o.eventStream.includeIdentifiers }).start();
  return new FanOutEventSink([base, stream]);
}
