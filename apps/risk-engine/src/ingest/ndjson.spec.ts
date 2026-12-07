import { parseBatch } from './ndjson.js';

const ev = (id: string) => JSON.stringify({ eventId: id, ts: '2026-12-05T15:00:01Z', method: 'GET', path: '/x', status: 200 });

describe('parseBatch', () => {
  it('parses one event per line, with LF or CRLF and a trailing newline', () => {
    expect(parseBatch(`${ev('a')}\n${ev('b')}\r\n${ev('c')}\n`).events.map((e) => e.eventId)).toEqual(['a', 'b', 'c']);
  });

  it('ignores blank lines and does not count them', () => {
    const r = parseBatch(`\n${ev('a')}\n   \n{bad\n`);
    expect(r.events).toHaveLength(1);
    expect(r.invalid).toEqual([{ line: 2, error: 'not valid JSON' }]);
  });

  it('keeps the valid lines when others are invalid', () => {
    const r = parseBatch(`${ev('a')}\n{"eventId":"b"}\n${ev('c')}`);
    expect(r.events.map((e) => e.eventId)).toEqual(['a', 'c']);
    expect(r.invalid).toEqual([{ line: 2, error: 'ts is required' }]);
  });

  it('returns nothing for an empty body', () => {
    expect(parseBatch('')).toEqual({ events: [], invalid: [] });
  });
});
