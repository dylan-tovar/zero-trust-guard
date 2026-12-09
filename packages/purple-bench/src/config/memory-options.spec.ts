import { describe, expect, it } from 'vitest';
import { assertNoOptions } from './memory-options.js';

describe('assertNoOptions', () => {
  it('accepts what the parser reports when no option was typed', () => {
    expect(() => assertNoOptions({ smoke: false, help: false, 'skip-latency': false })).not.toThrow();
  });

  it.each([{ policy: 'p.json' }, { seed: '1' }, { suite: 'all' }, { smoke: true }, { out: '' }])(
    'refuses %o instead of silently ignoring it',
    (typed) => {
      expect(() => assertNoOptions({ help: false, ...typed })).toThrow(`memory takes no options: --${Object.keys(typed)[0]}`);
    },
  );
});
