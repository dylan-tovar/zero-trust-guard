import { describe, expect, it } from 'vitest';
import { bearerKeyChecker } from './bearer-key.js';

describe('bearerKeyChecker', () => {
  const check = bearerKeyChecker('a-long-enough-key');

  it('accepts the exact key as a Bearer token', () => {
    expect(check('Bearer a-long-enough-key')).toBe(true);
  });

  it.each([undefined, '', 'a-long-enough-key', 'Basic a-long-enough-key', 'Bearer ', 'Bearer other', 'Bearer a-long-enough-key2', ['Bearer a-long-enough-key']])(
    'refuses %j',
    (header) => {
      expect(check(header)).toBe(false);
    },
  );

  it('refuses everything when no key is configured, even an empty token', () => {
    const none = bearerKeyChecker(undefined);
    expect(none('Bearer anything')).toBe(false);
    expect(none('Bearer x')).toBe(false);
    expect(bearerKeyChecker('')('Bearer x')).toBe(false);
  });
});
