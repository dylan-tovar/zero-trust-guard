import { describe, expect, it } from 'vitest';
import { FanOutEventSink } from './fan-out-event.sink';
import { NdjsonEventSink } from './ndjson-event.sink';

describe('FanOutEventSink.engine', () => {
  const engine = new NdjsonEventSink({ url: 'http://engine:4000', apiKey: 'k' });

  it('finds the engine emitter among its sinks', () => {
    expect(new FanOutEventSink([{ emit: () => undefined }, engine]).engine).toBe(engine);
  });

  it('finds it through the fan-outs the module wraps around the base sink', () => {
    const wrapped = new FanOutEventSink([new FanOutEventSink([{ emit: () => undefined }, engine]), { emit: () => undefined }]);
    expect(wrapped.engine).toBe(engine);
  });

  it('is undefined when there is none', () => {
    expect(new FanOutEventSink([new FanOutEventSink([{ emit: () => undefined }])]).engine).toBeUndefined();
  });
});
