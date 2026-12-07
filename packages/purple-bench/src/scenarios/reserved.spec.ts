import { describe, expect, it } from 'vitest';
import { KNOWN_FALSE_NEGATIVES } from './reserved.js';

describe('known false negatives', () => {
  it('stay under the default enumeration thresholds: 8 resources in 60 s, or 8 errors in a row', () => {
    for (const spec of KNOWN_FALSE_NEGATIVES) {
      if (spec.kind !== 'enumeration') throw new Error('only enumeration is declared as a false negative');
      expect(Math.floor(60_000 / spec.intervalMs) + 1).toBeLessThan(8);
      expect(spec.validEvery).toBeGreaterThan(0);
      expect(spec.validEvery).toBeLessThanOrEqual(8);
    }
  });
});
