import { FanOutEventSink } from '../adapters/fan-out-event.sink';
import { ReadinessEventSink, type ReadinessRedis } from '../adapters/readiness-event.sink';
import type { ResolvedOptions } from '../config/options';
import type { EventSink } from '../ports/event-sink';

/**
 * Adds the readiness counters next to whatever sink is in use, a custom one included: they feed
 * `guard-cli readiness` and are independent of where events are sent. `readiness: false` leaves the sink as is.
 */
export function withReadiness(base: EventSink, redis: ReadinessRedis, o: ResolvedOptions): EventSink {
  if (o.readiness === false) return base;
  const counters = new ReadinessEventSink(redis, { keyPrefix: o.redis.keyPrefix, retentionHours: o.readiness.retentionHours }).start();
  return new FanOutEventSink([base, counters]);
}
