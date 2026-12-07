import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseWriteIntent } from './write-intent.js';

describe('parseWriteIntent', () => {
  it('returns the operator and the reason, trimmed', () => {
    expect(parseWriteIntent({ operator: ' ana ', reason: ' false positive ', extra: 1 })).toEqual({ operator: 'ana', reason: 'false positive' });
  });

  it.each([
    ['no body', undefined],
    ['an array', []],
    ['a string', 'x'],
    ['no operator', { reason: 'r' }],
    ['no reason', { operator: 'o' }],
    ['a blank operator', { operator: '  ', reason: 'r' }],
    ['a numeric reason', { operator: 'o', reason: 5 }],
    ['an operator over 64 characters', { operator: 'o'.repeat(65), reason: 'r' }],
    ['a reason over 500 characters', { operator: 'o', reason: 'r'.repeat(501) }],
    ['a reason with a line break', { operator: 'o', reason: 'a\nb' }],
    ['an operator with a control character', { operator: 'o\u0007', reason: 'r' }],
  ])('refuses %s with 400', (_name, body) => {
    expect(() => parseWriteIntent(body)).toThrow(BadRequestException);
  });

  it('accepts the exact limits', () => {
    expect(() => parseWriteIntent({ operator: 'o'.repeat(64), reason: 'r'.repeat(500) })).not.toThrow();
  });
});
