import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuardEventRecord } from '../ports/event-sink';
import { NdjsonEventSink, type NdjsonSinkOptions } from './ndjson-event.sink';

const record = (over: Partial<GuardEventRecord> = {}): GuardEventRecord => ({
  eventId: 'e_1',
  ts: '2026-12-05T15:00:01.000Z',
  mode: 'full',
  method: 'GET',
  path: '/orders/42',
  decision: 'allow',
  would_reject: false,
  degraded: false,
  route_kind: 'sensitive',
  sid: 's_81',
  ip: '203.0.113.7',
  status: 404,
  latencyMs: 12,
  ...over,
});

type Call = { url: string; init: RequestInit };
function setup(answer: (n: number) => Response | Error | 'hang' = () => new Response(null, { status: 202 }), options: Partial<NdjsonSinkOptions> = {}) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    const r = answer(calls.length);
    if (r === 'hang') return new Promise<Response>(() => undefined);
    if (r instanceof Error) throw r;
    return r;
  });
  const sink = new NdjsonEventSink({ url: 'http://engine:4000/', apiKey: 'k3y', fetch: fetchMock as unknown as typeof fetch, ...options });
  const lines = (i: number) => String(calls[i]!.init.body).split('\n').map((l) => JSON.parse(l) as Record<string, unknown>);
  return { sink, calls, lines, fetchMock };
}

describe('NdjsonEventSink', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T15:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  describe('what it sends', () => {
    it('marks a request to a sensitive route, and says nothing about the others', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ eventId: 'e_1', route_kind: 'sensitive' }));
      sink.emit(record({ eventId: 'e_2', route_kind: 'public' }));
      sink.emit(record({ eventId: 'e_3', route_kind: 'low-risk' }));
      await sink.flush();
      expect(lines(0).map((l) => l.sensitive)).toEqual([true, undefined, undefined]);
    });

    it('sends the user of the session, spaces and accents included', async () => {
      const { sink, lines } = setup();
      for (const [i, sub] of ['auth0|42', 'José Pérez', 'CN=Ana Díaz,OU=Ventas'].entries()) sink.emit(record({ eventId: `e_${i}`, sub }));
      await sink.flush();
      expect(lines(0).map((l) => l.sub)).toEqual(['auth0|42', 'José Pérez', 'CN=Ana Díaz,OU=Ventas']);
    });

    it('leaves out a user the engine would refuse, and says so once', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { sink, lines } = setup();
      sink.emit(record({ eventId: 'e_1', sub: 'x'.repeat(257) }));
      sink.emit(record({ eventId: 'e_2', sub: 'line\nbreak' }));
      sink.emit(record({ eventId: 'e_3', sub: 'broken\ud800' }));
      await sink.flush();
      expect(lines(0).filter((l) => 'sub' in l)).toEqual([]);
      expect(warn.mock.calls.filter(([m]) => String(m).includes('user id'))).toHaveLength(1);
      expect(String(warn.mock.calls[0]![0])).not.toContain('xxx');
      warn.mockRestore();
    });

    it('posts NDJSON, one event per line, authenticated with the engine key', async () => {
      const { sink, calls, lines } = setup();
      sink.emit(record({ eventId: 'e_1' }));
      sink.emit(record({ eventId: 'e_2' }));
      await sink.flush();
      expect(calls).toHaveLength(1);
      expect(calls[0]!.url).toBe('http://engine:4000/v1/events');
      expect(calls[0]!.init.method).toBe('POST');
      expect(calls[0]!.init.headers).toEqual({ authorization: 'Bearer k3y', 'content-type': 'application/x-ndjson' });
      expect(lines(0).map((l) => l.eventId)).toEqual(['e_1', 'e_2']);
      expect(sink.stats()).toEqual({ sent: 2, dropped: 0, failedBatches: 0, buffered: 0 });
    });

    it('passes the resource hash on, and nothing when there is none', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ resource: '0123456789abcdef' }));
      sink.emit(record());
      await sink.flush();
      expect(lines(0)[0]).toMatchObject({ resource: '0123456789abcdef' });
      expect(lines(0)[1]).not.toHaveProperty('resource');
    });

    it('maps a record to the engine format, with the status the client received', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ reason: 'replay', jkt: 'abc_DEF-1', userAgent: 'curl/8', route: '/orders/:id', sdkVersion: '0.2.0' }));
      await sink.flush();
      expect(lines(0)[0]).toEqual({
        eventId: 'e_1',
        ts: '2026-12-05T15:00:01.000Z',
        sid: 's_81',
        ip: '203.0.113.7',
        userAgent: 'curl/8',
        method: 'GET',
        route: '/orders/:id',
        path: '/orders/42',
        sensitive: true,
        status: 404,
        reason: 'replay',
        jkt: 'abc_DEF-1',
        latencyMs: 12,
        mode: 'full',
        sdkVersion: '0.2.0',
      });
    });

    it('sends only what the engine understands: no decision flags, nothing that could hold a secret', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ would_reject: true, would_reject_reason: 'low_score', degraded: true }));
      await sink.flush();
      const keys = Object.keys(lines(0)[0]!);
      expect(keys).not.toEqual(expect.arrayContaining(['decision', 'would_reject', 'degraded', 'route_kind']));
      expect(lines(0)[0]!.reason).toBe('low_score'); // what the SDK would have done, when it did not do it
    });

    it('falls back to the SDK own answer when the real status is unknown', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ status: undefined, decision: 'reject', reason: 'blocked' }));
      sink.emit(record({ status: undefined, decision: 'allow' }));
      await sink.flush();
      expect(lines(0).map((l) => l.status)).toEqual([403, 200]);
    });

    it('invents an event id when the record has none, and leaves out values the engine would refuse', async () => {
      const { sink, lines } = setup();
      sink.emit(record({ eventId: undefined, ip: 'not-an-ip', sid: 'a:b@c' }));
      await sink.flush();
      const [event] = lines(0);
      expect(event!.eventId).toMatch(/^[0-9a-f-]{36}$/);
      expect(event).not.toHaveProperty('ip');
      expect(event).not.toHaveProperty('sid');
    });
  });

  describe('when the engine is not there', () => {
    it('never throws or waits on emit, and keeps the events for a retry', async () => {
      const { sink } = setup(() => new Error('connect ECONNREFUSED'));
      expect(() => sink.emit(record())).not.toThrow();
      await sink.flush();
      expect(sink.stats()).toEqual({ sent: 0, dropped: 0, failedBatches: 1, buffered: 1 });
    });

    it('waits before trying again, longer each time, then delivers what it kept', async () => {
      const { sink, calls } = setup((n) => (n <= 2 ? new Error('down') : new Response(null, { status: 202 })));
      sink.emit(record());
      await sink.flush();
      expect(calls).toHaveLength(1);
      await sink.flush(); // too soon
      expect(calls).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      await sink.flush(); // second failure: next wait is 2 s
      expect(calls).toHaveLength(2);
      vi.advanceTimersByTime(1999);
      await sink.flush();
      expect(calls).toHaveLength(2);
      vi.advanceTimersByTime(1);
      await sink.flush();
      expect(calls).toHaveLength(3);
      expect(sink.stats()).toEqual({ sent: 1, dropped: 0, failedBatches: 2, buffered: 0 });
    });

    it.each([503, 429, 408])('treats %i as temporary', async (status) => {
      const { sink } = setup(() => new Response(null, { status }));
      sink.emit(record());
      await sink.flush();
      expect(sink.stats()).toMatchObject({ buffered: 1, dropped: 0, failedBatches: 1 });
    });

    it.each([401, 413, 415])('drops and counts a batch the engine refuses with %i, without retrying it', async (status) => {
      const { sink, calls } = setup(() => new Response(null, { status }));
      sink.emit(record());
      sink.emit(record({ eventId: 'e_2' }));
      await sink.flush();
      expect(sink.stats()).toEqual({ sent: 0, dropped: 2, failedBatches: 1, buffered: 0 });
      await sink.flush();
      expect(calls).toHaveLength(1);
    });

    it('bounds the buffer: the oldest events are dropped and counted', async () => {
      const { sink, calls, lines } = setup(() => new Response(null, { status: 202 }), { maxBuffer: 3, batchSize: 100 });
      for (let i = 1; i <= 5; i += 1) sink.emit(record({ eventId: `e_${i}` }));
      expect(sink.stats()).toMatchObject({ dropped: 2, buffered: 3 });
      await sink.flush();
      expect(calls).toHaveLength(1);
      expect(lines(0).map((l) => l.eventId)).toEqual(['e_3', 'e_4', 'e_5']);
    });

    it('keeps the buffer bounded while it fails, even as new events arrive', async () => {
      const { sink } = setup(() => new Error('down'), { maxBuffer: 4, batchSize: 3 });
      for (let i = 1; i <= 6; i += 1) sink.emit(record({ eventId: `e_${i}` })); // a batch of 3 failed on the way
      await sink.flush();
      for (let i = 7; i <= 12; i += 1) sink.emit(record({ eventId: `e_${i}` }));
      const { buffered, dropped } = sink.stats();
      expect(buffered).toBeLessThanOrEqual(4);
      expect(buffered + dropped).toBe(12); // nothing disappears without being counted
    });

    it('does not let a hung engine hold the requests: the call is aborted after the timeout', async () => {
      const { sink, fetchMock } = setup(() => new Error('timeout'), { timeoutMs: 50 });
      sink.emit(record());
      await sink.flush();
      const init = fetchMock.mock.calls[0]![1] as RequestInit;
      expect(init.signal).toBeInstanceOf(AbortSignal);
    });
  });

  describe('batching', () => {
    it('sends full batches as soon as they fill, without waiting for the timer', async () => {
      const { sink, calls } = setup(undefined, { batchSize: 3 });
      for (let i = 0; i < 3; i += 1) sink.emit(record({ eventId: `e_${i}` }));
      await sink.flush();
      expect(calls).toHaveLength(1);
      expect(calls[0]!.init.body).toContain('e_2');
    });

    it('splits a long buffer into batches of at most batchSize', async () => {
      const { sink, calls, lines } = setup(undefined, { batchSize: 2, maxBuffer: 10 });
      // Down at first, so the events pile up.
      sink['lines'].push(...Array.from({ length: 5 }, (_, i) => JSON.stringify({ eventId: `e_${i}`, ts: 't', method: 'GET', path: '/', status: 200 })));
      await sink.flush();
      expect(calls.map((_c, i) => lines(i).length)).toEqual([2, 2, 1]);
    });

    it('shares one flush between concurrent callers', async () => {
      const { sink, calls } = setup();
      sink.emit(record());
      await Promise.all([sink.flush(), sink.flush(), sink.flush()]);
      expect(calls).toHaveLength(1);
    });

    it('flushes on a timer once started, and the timer does not keep the process alive', async () => {
      const { sink, calls } = setup(undefined, { flushIntervalMs: 500 });
      sink.start();
      sink.emit(record());
      await vi.advanceTimersByTimeAsync(500);
      expect(calls).toHaveLength(1);
      await sink.close();
    });
  });

  describe('close', () => {
    it('delivers what is left, even when a retry was pending', async () => {
      const { sink, calls } = setup((n) => (n === 1 ? new Error('down') : new Response(null, { status: 202 })));
      sink.emit(record());
      await sink.flush();
      await sink.close();
      expect(calls).toHaveLength(2);
      expect(sink.stats()).toMatchObject({ sent: 1, dropped: 0, buffered: 0 });
    });

    it('gives up after its time limit and counts what it could not deliver as lost', async () => {
      const { sink } = setup(() => 'hang', { closeTimeoutMs: 100 });
      sink.emit(record());
      sink.emit(record({ eventId: 'e_2' }));
      const closing = sink.close();
      await vi.advanceTimersByTimeAsync(100);
      await closing;
      expect(sink.stats().dropped).toBe(2);
    });
  });
});
