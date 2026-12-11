import { describe, expect, it } from 'vitest';
import { parseIsoDate, toIsoDate } from './date.ts';

describe('ISO dates for the filters', () => {
  it('reads yyyy-mm-dd as that calendar day, whatever the time zone', () => {
    const date = parseIsoDate('2026-12-11')!;
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 11]);
  });

  it('refuses anything that is not a real day', () => {
    for (const bad of ['', '2026-2-3', '2026-02-30', '2026-13-01', '11/12/2026', 'tomorrow', '2026-12-11x']) expect(parseIsoDate(bad)).toBeUndefined();
  });

  it('writes a day back as yyyy-mm-dd with zero padding, and round-trips', () => {
    expect(toIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(toIsoDate(parseIsoDate('2024-02-29')!)).toBe('2024-02-29');
  });
});
