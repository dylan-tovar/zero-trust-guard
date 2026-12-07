import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { optionalDate, optionalInt, optionalOneOf, optionalText } from './query.js';

describe('query readers', () => {
  it('treat a missing or empty parameter as absent', () => {
    expect(optionalText({}, 'a')).toBeUndefined();
    expect(optionalText({ a: '' }, 'a')).toBeUndefined();
    expect(optionalInt({}, 'n', 1, 5)).toBeUndefined();
  });

  it('refuse a repeated parameter, which Express turns into an array', () => {
    expect(() => optionalText({ a: ['x', 'y'] }, 'a')).toThrow(BadRequestException);
    expect(() => optionalText({ a: { b: 'x' } }, 'a')).toThrow(BadRequestException);
  });

  it('read bounded integers only', () => {
    expect(optionalInt({ n: '5' }, 'n', 1, 5)).toBe(5);
    for (const n of ['0', '6', '-1', '1.5', '1e1', 'x']) expect(() => optionalInt({ n }, 'n', 1, 5)).toThrow(BadRequestException);
  });

  it('read ISO dates and refuse the rest', () => {
    expect(optionalDate({ d: '2026-12-07T10:00:00Z' }, 'd')?.toISOString()).toBe('2026-12-07T10:00:00.000Z');
    expect(() => optionalDate({ d: 'yesterday' }, 'd')).toThrow(BadRequestException);
  });

  it('accept only the listed values', () => {
    expect(optionalOneOf({ a: 'x' }, 'a', ['x', 'y'] as const)).toBe('x');
    expect(() => optionalOneOf({ a: 'z' }, 'a', ['x', 'y'] as const)).toThrow(BadRequestException);
  });
});
