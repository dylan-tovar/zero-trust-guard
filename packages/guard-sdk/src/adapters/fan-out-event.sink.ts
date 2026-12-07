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
    return this.sinks.find((s): s is NdjsonEventSink => s instanceof NdjsonEventSink);
  }
}
