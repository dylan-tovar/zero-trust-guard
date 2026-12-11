import { describe, expect, it } from 'vitest';
import { first, formatAgo, formatClock, formatRemaining, formatTime, positiveInt, query, shorten } from './format.ts';

describe('format', () => {
  it('writes times in UTC, and a dash for nothing or nonsense', () => {
    expect(formatTime('2026-12-07T14:03:22.123Z')).toBe('2026-12-07 14:03:22 UTC');
    for (const bad of [null, undefined, '', 'not a date']) expect(formatTime(bad)).toBe('—');
  });

  it('says how long a block has left', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
    expect(formatRemaining(at(-1), now)).toBe('ended');
    expect(formatRemaining(at(45), now)).toBe('45 s');
    expect(formatRemaining(at(600), now)).toBe('10 min');
    expect(formatRemaining(at(7200), now)).toBe('2 h');
    expect(formatRemaining(at(5 * 86_400), now)).toBe('5 days');
    expect(formatRemaining('nonsense', now)).toBe('—');
  });

  it('cuts long text and leaves short text alone', () => {
    expect(shorten('abc', 5)).toBe('abc');
    expect(shorten('abcdef', 5)).toBe('abcde…');
  });

  it('reads one clean value from a query string', () => {
    expect(first(['a', 'b'])).toBe('a');
    expect(first('  x ')).toBe('x');
    expect(first('')).toBeUndefined();
    expect(first(undefined)).toBeUndefined();
    expect(first('y'.repeat(500))).toHaveLength(200);
  });

  it('accepts only positive whole numbers', () => {
    expect(positiveInt('42')).toBe(42);
    for (const bad of ['0', '-1', '1.5', 'abc', '1e3', '9'.repeat(30), undefined]) expect(positiveInt(bad)).toBeUndefined();
  });

  it('builds a query string without the empty parts, and encodes the rest', () => {
    expect(query({ a: '1', b: undefined, c: '', d: 2 })).toBe('?a=1&d=2');
    expect(query({})).toBe('');
    expect(query({ ip: '<img src=x>&x=1' })).toBe('?ip=%3Cimg+src%3Dx%3E%26x%3D1');
  });

  it('says how long ago something happened, in both languages, and a dash for nonsense', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
    expect(formatAgo(ago(20), now)).toBe('just now');
    expect(formatAgo(ago(-30), now)).toBe('just now');
    expect(formatAgo(ago(120), now)).toBe('2 min ago');
    expect(formatAgo(ago(3600 + 60), now)).toBe('1 h ago');
    expect(formatAgo(ago(3 * 3600), now)).toBe('3 h ago');
    expect(formatAgo(ago(2 * 86_400), now)).toBe('2 d ago');
    expect(formatAgo(ago(120), now, 'es')).toBe('hace 2 min');
    expect(formatAgo(ago(20), now, 'es')).toBe('ahora');
    expect(formatAgo('not a date', now)).toBe('—');
  });

  it('writes just the time of day in UTC, and a dash for nonsense', () => {
    expect(formatClock('2026-12-11T10:02:51.900Z')).toBe('10:02:51 UTC');
    expect(formatClock('not a date')).toBe('—');
  });
});
