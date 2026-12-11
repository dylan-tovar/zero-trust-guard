import { describe, expect, it } from 'vitest';
import { hourlyCounts, weekdayHourGrid } from './incident-stats';

const at = (iso: string) => ({ createdAt: iso });
// Friday 2026-12-11, 10:30 UTC.
const NOW = Date.parse('2026-12-11T10:30:00Z');

describe('hourlyCounts', () => {
  it('gives 24 buckets, oldest first, the last one being the current hour', () => {
    const counts = hourlyCounts([at('2026-12-11T10:05:00Z'), at('2026-12-11T10:29:00Z'), at('2026-12-11T09:59:00Z')], NOW);
    expect(counts).toHaveLength(24);
    expect(counts[23]).toBe(2);
    expect(counts[22]).toBe(1);
  });

  it('puts the first hour of the window in bucket 0 and ignores anything older', () => {
    const counts = hourlyCounts([at('2026-12-10T11:00:00Z'), at('2026-12-10T10:59:59Z')], NOW);
    expect(counts[0]).toBe(1);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('ignores incidents in the future', () => {
    expect(hourlyCounts([at('2026-12-11T11:00:00Z')], NOW).reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('weekdayHourGrid', () => {
  it('counts by weekday (Monday first) and hour, in UTC', () => {
    // 2026-12-11 is a Friday, 2026-12-07 a Monday.
    const { grid, total, max } = weekdayHourGrid([at('2026-12-11T03:10:00Z'), at('2026-12-11T03:40:00Z'), at('2026-12-07T23:59:00Z')], NOW, 7);
    expect(grid).toHaveLength(7);
    expect(grid[0]).toHaveLength(24);
    expect(grid[4]?.[3]).toBe(2);
    expect(grid[0]?.[23]).toBe(1);
    expect(total).toBe(3);
    expect(max).toBe(2);
  });

  it('only looks back as far as the range asks', () => {
    const items = [at('2026-12-09T10:00:00Z'), at('2026-11-20T10:00:00Z')];
    expect(weekdayHourGrid(items, NOW, 7).total).toBe(1);
    expect(weekdayHourGrid(items, NOW, 30).total).toBe(2);
  });

  it('has a zero maximum when nothing happened', () => {
    expect(weekdayHourGrid([], NOW, 7)).toMatchObject({ total: 0, max: 0 });
  });
});
