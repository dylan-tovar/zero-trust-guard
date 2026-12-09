import { describe, expect, it, vi } from 'vitest';
import type { EventStreamRedis } from '../adapters/event-stream.sink';
import { validateOptions } from '../config/validate-options';
import type { EventSink } from '../ports/event-sink';
import { withEventStream } from './with-event-stream';

const redis: EventStreamRedis = { pipeline: () => ({ xadd: () => undefined, exec: async () => [] }) };
const resolve = (extra: object = {}) => validateOptions({ redis: { url: 'redis://x', keyPrefix: 'p:' }, ...extra });

describe('withEventStream', () => {
  it('is off by default: the base sink is returned untouched', () => {
    const base: EventSink = { emit: vi.fn() };
    expect(withEventStream(base, redis, resolve())).toBe(base);
  });

  it('adds the stream next to the base sink when eventStream is set', async () => {
    const base: EventSink = { emit: vi.fn() };
    const sink = withEventStream(base, redis, resolve({ eventStream: {} }));
    expect(sink).not.toBe(base);
    await sink.close?.();
  });

  it('rejects an invalid maxLen', () => {
    expect(() => resolve({ eventStream: { maxLen: 0 } })).toThrow(/eventStream\.maxLen/);
  });
});
