import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it } from 'vitest';
import { serializeEvent } from '../../../guard-sdk/src/adapters/event-stream.sink';
import type { GuardEventRecord } from '../../../guard-sdk/src/ports/event-sink';
import { parseSince, runEvents, type EventsDeps, type EventsOptions } from './events.js';

const NOW = new Date('2026-12-09T14:30:00Z');
const record = (over: Partial<GuardEventRecord> = {}): GuardEventRecord => ({
  ts: '2026-12-09T14:20:00Z', mode: 'observe', method: 'GET', path: '/orders/1', route: '/orders/:id', decision: 'allow',
  would_reject: false, degraded: false, route_kind: 'sensitive', auth_scheme: 'bearer', ip: '10.0.0.9', ...over,
});

function harness(events: GuardEventRecord[] | Error, over: Partial<EventsOptions> = {}) {
  const out: string[] = [];
  const asked: Array<[string, number, number]> = [];
  const deps: EventsDeps = {
    log: (l) => out.push(l),
    error: (l) => out.push(l),
    now: () => NOW,
    readEvents: async (key, since, max) => {
      asked.push([key, since, max]);
      if (events instanceof Error) throw events;
      return events.map((e) => serializeEvent(e, false));
    },
  };
  const options: EventsOptions = { redisUrl: 'redis://localhost:6379', prefix: 'app:', sinceMinutes: 60, wouldReject: false, limit: 50, json: false, ...over };
  return { deps, options, asked, text: () => stripVTControlCharacters(out.join('\n')) };
}

const wouldReject = record({ would_reject: true, would_reject_reason: 'dpop_required' });

describe('events command', () => {
  it('reads <prefix>events from the start of the window', async () => {
    const h = harness([record()]);
    expect(await runEvents(h.options, h.deps)).toBe(0);
    expect(h.asked[0]![0]).toBe('app:events');
    expect(h.asked[0]![1]).toBe(NOW.getTime() - 3_600_000);
  });

  it('--would-reject shows only what a stricter mode would reject, with the reason', async () => {
    const h = harness([record(), wouldReject]);
    await runEvents({ ...h.options, wouldReject: true }, h.deps);
    expect(h.text()).toMatch(/would reject dpop_required/);
    expect(h.text()).toContain('1 of 1 matching');
  });

  it('filters by reason and by route text', async () => {
    const other = record({ method: 'POST', path: '/pay', route: '/pay', would_reject: true, would_reject_reason: 'replay' });
    const h = harness([wouldReject, other]);
    await runEvents({ ...h.options, reason: 'replay' }, h.deps);
    expect(h.text()).toContain('POST /pay');
    expect(h.text()).not.toContain('/orders');
    const h2 = harness([wouldReject, other]);
    await runEvents({ ...h2.options, route: 'GET /orders' }, h2.deps);
    expect(h2.text()).toContain('/orders/:id');
  });

  it('--json prints the matching events and nothing else', async () => {
    const h = harness([wouldReject]);
    await runEvents({ ...h.options, json: true, wouldReject: true }, h.deps);
    const parsed = JSON.parse(h.text());
    expect(parsed).toHaveLength(1);
    expect(parsed[0].would_reject_reason).toBe('dpop_required');
    expect('ip' in parsed[0]).toBe(false);
  });

  it('respects --limit and says how many matched', async () => {
    const h = harness([record(), record(), record()]);
    await runEvents({ ...h.options, limit: 2 }, h.deps);
    expect(h.text()).toContain('2 of 3 matching');
  });

  it('explains how to turn the stream on when nothing is stored', async () => {
    const h = harness([]);
    expect(await runEvents(h.options, h.deps)).toBe(0);
    expect(h.text()).toMatch(/eventStream/);
  });

  it('exits 1 with a clear message when Redis cannot be read, without the credentials', async () => {
    const h = harness(new Error('ECONNREFUSED'), { redisUrl: 'redis://:secret@host:6379' });
    expect(await runEvents(h.options, h.deps)).toBe(1);
    expect(h.text()).toContain('redis://host:6379');
    expect(h.text()).not.toContain('secret');
  });

  it('rejects an invalid --limit or --since', async () => {
    expect(await runEvents({ ...harness([]).options, limit: 0 }, harness([]).deps)).toBe(1);
    expect(await runEvents({ ...harness([]).options, sinceMinutes: parseSince('soon') }, harness([]).deps)).toBe(1);
  });

  it('parses durations', () => {
    expect([parseSince('30m'), parseSince('6h'), parseSince('2d')]).toEqual([30, 360, 2880]);
    expect(parseSince('1w')).toBeNaN();
  });
});
