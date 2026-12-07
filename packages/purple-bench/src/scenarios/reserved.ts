import type { AbuseSpec } from './abuse.js';

/**
 * Reserved scenarios: other pace, volume and order. NEVER used to tune. If one
 * of them informs a change in weights or thresholds, it stops being reserved:
 * move it to `tuning.ts` and write a new one.
 */
export const RESERVED: readonly AbuseSpec[] = [
  {
    kind: 'burst',
    id: 'burst-reserved-waves',
    runs: 10,
    phases: [
      { requests: 80, durationMs: 2_000, pauseAfterMs: 2_000 },
      { requests: 70, durationMs: 2_000, pauseAfterMs: 1_000 },
      { requests: 90, durationMs: 4_000, pauseAfterMs: 0 },
    ],
  },
  { kind: 'enumeration', id: 'enumeration-reserved-mixed', runs: 10, requests: 60, intervalMs: 250, order: 'random', validEvery: 4 },
];

/**
 * Stays under every threshold on purpose: expected to escape, and reported as such. At 10 s apart no minute holds
 * 8 resources, and the valid read every 6th request breaks the run of errors (whose window every error renews).
 */
export const KNOWN_FALSE_NEGATIVES: readonly AbuseSpec[] = [
  { kind: 'enumeration', id: 'enumeration-slow', runs: 1, requests: 18, intervalMs: 10_000, order: 'sequential', validEvery: 6 },
];
