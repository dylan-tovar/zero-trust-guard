import { describe, expect, it } from 'vitest';
import { matchPrefix } from './select.ts';

const labels = ['Any', 'Penalized', 'Session blocked', 'Address blocked', 'User restricted'];

describe('matchPrefix', () => {
  it('finds the next option that starts with what was typed, ignoring case', () => {
    expect(matchPrefix(labels, 'pe', 0)).toBe(1);
    expect(matchPrefix(labels, 'SES', 0)).toBe(2);
  });

  it('starts after the current option, so repeating a letter cycles through the matches', () => {
    expect(matchPrefix(['Same', 'Sand', 'Salt'], 's', 0)).toBe(1);
    expect(matchPrefix(['Same', 'Sand', 'Salt'], 's', 2)).toBe(0);
  });

  it('can stay on the current option when it is the only match, and finds nothing otherwise', () => {
    expect(matchPrefix(labels, 'a', 3)).toBe(0);
    expect(matchPrefix(labels, 'user', 4)).toBe(4);
    expect(matchPrefix(labels, 'zzz', 0)).toBe(-1);
    expect(matchPrefix(labels, '', 0)).toBe(-1);
  });
});
