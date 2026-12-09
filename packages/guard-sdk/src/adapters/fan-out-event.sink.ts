import type { EventSink, GuardEventRecord } from '../ports/event-sink';
import { NdjsonEventSink } from './ndjson-event.sink';

/** Gives every event to several sinks. One that fails never keeps the others from seeing it. */
export class FanOutEventSink implements EventSink {
  constructor(private readonly sinks: readonly EventSink[]) {}

  emit(event: GuardEventRecord): void {
    for (const sink of this.sinks) {
      try {
        const result = sink.emit(event);
        if (result instanceof Promise) result.catch(() => undefined);
      } catch {
        // A failing sink must not hide the event from the next one.
      }
    }
  }

  async close(): Promise<void> {
    await Promise.all(this.sinks.map((s) => Promise.resolve().then(() => s.close?.()).catch(() => undefined)));
  }

  /** The emitter to the risk engine, when there is one, to read its loss counters. */
  get engine(): NdjsonEventSink | undefined {
    for (const sink of this.sinks) {
      if (sink instanceof NdjsonEventSink) return sink;
      // The module wraps the base sink with the readiness counters and the event stream: look through them.
      if (sink instanceof FanOutEventSink && sink.engine) return sink.engine;
    }
    return undefined;
  }
}
