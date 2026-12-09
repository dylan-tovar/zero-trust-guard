import { describe, expect, it, vi } from 'vitest';
import { FanOutEventSink } from '../adapters/fan-out-event.sink';
import type { ReadinessRedis } from '../adapters/readiness-event.sink';
import { validateOptions } from '../config/validate-options';
import type { EventSink, GuardEventRecord } from '../ports/event-sink';
import { withReadiness } from './with-readiness';

const record: GuardEventRecord = {
  ts: '2026-12-09T14:05:00Z', mode: 'observe', method: 'GET', path: '/x', decision: 'allow',
  would_reject: false, degraded: false, route_kind: 'low-risk', auth_scheme: 'dpop',
};
const redis: ReadinessRedis = { pipeline: () => ({ hincrby: () => undefined, expire: () => undefined, exec: async () => [] }) };
const resolve = (extra: object = {}) => validateOptions({ redis: { url: 'redis://x', keyPrefix: 'p:' }, ...extra });

describe('withReadiness', () => {
  it('adds the readiness counters next to the base sink, which still receives every event', async () => {
    const base: EventSink = { emit: vi.fn() };
    const sink = withReadiness(base, redis, resolve());
    expect(sink).toBeInstanceOf(FanOutEventSink);
    await sink.emit(record);
    expect(base.emit).toHaveBeenCalledWith(record);
    await sink.close?.();
  });

  it('also runs when a custom eventSink replaces the logger and the engine', async () => {
    const custom: EventSink = { emit: vi.fn() };
    const sink = withReadiness(custom, redis, resolve({ eventSink: custom }));
    expect(sink).not.toBe(custom);
    await sink.close?.();
  });

  it('readiness: false leaves the base sink untouched', () => {
    const base: EventSink = { emit: vi.fn() };
    expect(withReadiness(base, redis, resolve({ readiness: false }))).toBe(base);
  });

  it('closing the combined sink closes the base sink too', async () => {
    const close = vi.fn(async () => undefined);
    const sink = withReadiness({ emit: vi.fn(), close }, redis, resolve());
    await sink.close?.();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('readiness option validation', () => {
  it('is on by default, keeps a week of counters, and accepts false or a custom retention', () => {
    expect(resolve().readiness).toEqual({ retentionHours: 168 });
    expect(resolve({ readiness: false }).readiness).toBe(false);
    expect(resolve({ readiness: { retentionHours: 24 } }).readiness).toEqual({ retentionHours: 24 });
  });

  it.each([0, -1, 1.5, 24 * 31])('rejects retentionHours %s', (retentionHours) => {
    expect(() => resolve({ readiness: { retentionHours } })).toThrow(/readiness\.retentionHours/);
  });
});
