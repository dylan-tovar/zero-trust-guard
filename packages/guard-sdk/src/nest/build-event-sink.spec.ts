import { describe, expect, it } from 'vitest';
import { FanOutEventSink } from '../adapters/fan-out-event.sink';
import { LoggerEventSink } from '../adapters/logger-event.sink';
import { NdjsonEventSink } from '../adapters/ndjson-event.sink';
import { validateOptions } from '../config/validate-options';
import type { EventSink } from '../ports/event-sink';
import { buildEventSink } from './build-event-sink';

const build = (extra: object = {}) => buildEventSink(validateOptions({ redis: { url: 'redis://x' }, ...extra }));

describe('buildEventSink', () => {
  it('logs only, as in v0.1, when no engine is configured', () => {
    expect(build()).toBeInstanceOf(LoggerEventSink);
  });

  it.each([
    ['an empty URL', { url: '', apiKey: 'k' }],
    ['an empty key', { url: 'http://engine:4000', apiKey: '' }],
    ['both unset, as the CLI template writes them', { url: '', apiKey: '' }],
    ['a URL that is not http(s)', { url: 'ftp://engine', apiKey: 'k' }],
    ['text that is not a URL', { url: 'engine:4000 oops', apiKey: 'k' }],
  ])('does not send events, and does not fail, with %s', (_n, riskEngine) => {
    expect(build({ riskEngine })).toBeInstanceOf(LoggerEventSink);
  });

  it('logs and sends to the engine when it is configured', () => {
    const sink = build({ riskEngine: { url: 'http://engine:4000', apiKey: 'k' } }) as FanOutEventSink;
    expect(sink).toBeInstanceOf(FanOutEventSink);
    expect(sink.engine).toBeInstanceOf(NdjsonEventSink);
    void sink.close();
  });

  it('lets a custom sink replace everything, even when an engine is configured', () => {
    const custom: EventSink = { emit: () => undefined };
    expect(build({ eventSink: custom, riskEngine: { url: 'http://engine:4000', apiKey: 'k' } })).toBe(custom);
  });
});

describe('FanOutEventSink', () => {
  const event = { ts: 't', mode: 'full', method: 'GET', path: '/', decision: 'allow', would_reject: false, degraded: false, route_kind: 'public' } as const;

  it('gives the event to every sink, even when one throws or rejects', () => {
    const seen: string[] = [];
    const sink = new FanOutEventSink([
      { emit: () => { throw new Error('x'); } },
      { emit: () => Promise.reject(new Error('y')) },
      { emit: () => void seen.push('last') },
    ]);
    expect(() => sink.emit(event)).not.toThrow();
    expect(seen).toEqual(['last']);
  });

  it('tolerates a sink whose close throws or is not async', async () => {
    const closed: string[] = [];
    const sink = new FanOutEventSink([
      { emit: () => undefined, close: (() => { throw new Error('x'); }) as () => Promise<void> },
      { emit: () => undefined, close: (() => void closed.push('b')) as unknown as () => Promise<void> },
    ]);
    await expect(sink.close()).resolves.toBeUndefined();
    expect(closed).toEqual(['b']);
  });

  it('closes every sink, even when one fails to close', async () => {
    const closed: string[] = [];
    const sink = new FanOutEventSink([
      { emit: () => undefined, close: () => Promise.reject(new Error('x')) },
      { emit: () => undefined, close: async () => void closed.push('b') },
    ]);
    await sink.close();
    expect(closed).toEqual(['b']);
  });
});
