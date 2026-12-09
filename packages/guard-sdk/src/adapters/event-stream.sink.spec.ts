import { describe, expect, it } from 'vitest';
import type { GuardEventRecord } from '../ports/event-sink';
import { EventStreamSink, type EventStreamRedis } from './event-stream.sink';

const event = (over: Partial<GuardEventRecord> = {}): GuardEventRecord => ({
  ts: '2026-12-09T14:05:00Z', mode: 'observe', method: 'GET', path: '/orders/1', decision: 'allow',
  would_reject: true, would_reject_reason: 'dpop_required', degraded: false, route_kind: 'sensitive',
  ip: '10.0.0.1', sid: 's1', userAgent: 'curl', jkt: 'abc', sub: 'user-1', ...over,
});

function fakeRedis(mode: 'ok' | 'down' | 'partial' = 'ok') {
  const added: Array<Array<string | number>> = [];
  const redis: EventStreamRedis = {
    pipeline() {
      const ops: Array<Array<string | number>> = [];
      const p = {
        xadd(key: string, ...args: Array<string | number>) { ops.push([key, ...args]); return p; },
        async exec() {
          if (mode === 'down') throw new Error('redis down');
          ops.forEach((op) => added.push(op));
          return ops.map((_, i) => [mode === 'partial' && i === 0 ? new Error('OOM') : null, '1-0']);
        },
      };
      return p;
    },
  };
  return { redis, added };
}

describe('EventStreamSink', () => {
  it('adds each event to a capped stream under <prefix>events, in one batch', async () => {
    const { redis, added } = fakeRedis();
    const sink = new EventStreamSink(redis, { keyPrefix: 'app:', maxLen: 500 });
    sink.emit(event());
    sink.emit(event({ path: '/b' }));
    await sink.flush();
    expect(added).toHaveLength(2);
    expect(added[0]!.slice(0, 6)).toEqual(['app:events', 'MAXLEN', '~', 500, '*', 'e']);
    expect(sink.stats).toEqual({ written: 2, dropped: 0 });
  });

  it('leaves out ip, sid, sub, userAgent and jkt unless includeIdentifiers is true', async () => {
    for (const include of [false, true]) {
      const { redis, added } = fakeRedis();
      const sink = new EventStreamSink(redis, { includeIdentifiers: include });
      sink.emit(event());
      await sink.flush();
      const stored = JSON.parse(String(added[0]![6]));
      expect(stored.path).toBe('/orders/1');
      expect(stored.would_reject_reason).toBe('dpop_required');
      expect('ip' in stored).toBe(include);
      expect('userAgent' in stored).toBe(include);
      expect('sub' in stored).toBe(include);
    }
  });

  it('drops the batch, never throws, when Redis is down', async () => {
    const sink = new EventStreamSink(fakeRedis('down').redis);
    sink.emit(event());
    await expect(sink.flush()).resolves.toBeUndefined();
    expect(sink.stats).toEqual({ written: 0, dropped: 1 });
  });

  it('counts a command that Redis rejected inside an otherwise successful pipeline as dropped', async () => {
    const sink = new EventStreamSink(fakeRedis('partial').redis);
    sink.emit(event());
    sink.emit(event());
    await sink.flush();
    expect(sink.stats).toEqual({ written: 1, dropped: 1 });
  });

  it('drops the newest events once the buffer is full', async () => {
    const { redis, added } = fakeRedis();
    const sink = new EventStreamSink(redis, { maxBuffered: 2 });
    for (let i = 0; i < 5; i++) sink.emit(event());
    await sink.flush();
    expect(added).toHaveLength(2);
    expect(sink.stats).toEqual({ written: 2, dropped: 3 });
  });

  it('close flushes what is buffered', async () => {
    const { redis, added } = fakeRedis();
    const sink = new EventStreamSink(redis).start();
    sink.emit(event());
    await sink.close();
    expect(added).toHaveLength(1);
  });
});
