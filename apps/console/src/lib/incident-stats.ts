const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface Dated {
  createdAt: string;
}

/** Incidents per hour for the last 24 hours: oldest first, the last bucket being the hour in progress. */
export function hourlyCounts(items: readonly Dated[], now: number): number[] {
  const end = Math.floor(now / HOUR_MS) * HOUR_MS + HOUR_MS;
  const start = end - 24 * HOUR_MS;
  const counts = Array.from({ length: 24 }, () => 0);
  for (const { createdAt } of items) {
    const at = Date.parse(createdAt);
    if (at >= start && at < end && at <= now) counts[Math.floor((at - start) / HOUR_MS)]! += 1;
  }
  return counts;
}

export interface WeekdayHourGrid {
  /** grid[weekday][hour], Monday first, in UTC. */
  grid: number[][];
  total: number;
  max: number;
}

/** Incidents by weekday and hour over the last `days` days. */
export function weekdayHourGrid(items: readonly Dated[], now: number, days: number): WeekdayHourGrid {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const since = now - days * DAY_MS;
  let total = 0;
  let max = 0;
  for (const { createdAt } of items) {
    const at = Date.parse(createdAt);
    if (at < since || at > now) continue;
    const date = new Date(at);
    const row = grid[(date.getUTCDay() + 6) % 7]!;
    const hour = date.getUTCHours();
    row[hour]! += 1;
    total += 1;
    max = Math.max(max, row[hour]!);
  }
  return { grid, total, max };
}
