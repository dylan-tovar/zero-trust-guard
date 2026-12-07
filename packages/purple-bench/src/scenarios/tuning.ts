import type { AbuseSpec } from './abuse.js';

/** Used to calibrate weights and thresholds. Seen results here say little about detection in general. */
export const TUNING: readonly AbuseSpec[] = [
  // About 120 requests in 4 s, and it keeps going: the PRD's "if it persists".
  { kind: 'burst', id: 'burst-tuning', runs: 10, phases: [{ requests: 240, durationMs: 8_000, pauseAfterMs: 0 }] },
  { kind: 'enumeration', id: 'enumeration-tuning', runs: 10, requests: 60, intervalMs: 100, order: 'sequential', validEvery: 0 },
];
