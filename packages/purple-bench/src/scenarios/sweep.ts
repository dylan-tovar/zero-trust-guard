import type { AbuseRun, EnumerationSpec } from './abuse.js';

/**
 * Enumeration variants that map where an attacker stops being blocked, one run each. They measure, they do not
 * gate: results here must not be used to claim detection, which stays with the reserved scenarios.
 */
const PACES_MS = [250, 1_000, 3_000, 7_000, 10_000];
/** Every n-th request reads an order the attacker owns; 0 never does. */
const VALID_READS = [
  { every: 0, label: 'no valid reads' },
  { every: 4, label: '1 in 4 valid' },
  { every: 2, label: '1 in 2 valid' },
];
const PACE_REQUESTS = 24;
const VOLUMES = [6, 8, 10, 12, 16];
const VOLUME_PACE_MS = 250;

export interface Variant {
  readonly axis: 'pace' | 'volume';
  readonly spec: EnumerationSpec;
}

export interface VariantResult {
  readonly variant: Variant;
  readonly run: AbuseRun;
}

const variant = (axis: Variant['axis'], intervalMs: number, requests: number, validEvery: number): Variant => ({
  axis,
  spec: { kind: 'enumeration', id: `sweep-${axis}-${intervalMs}ms-${requests}req-${validEvery}valid`, runs: 1, requests, intervalMs, order: 'sequential', validEvery },
});

export function sweepVariants(): Variant[] {
  return [
    ...PACES_MS.flatMap((pace) => VALID_READS.map(({ every }) => variant('pace', pace, PACE_REQUESTS, every))),
    ...VOLUMES.map((requests) => variant('volume', VOLUME_PACE_MS, requests, 0)),
  ];
}

const outcome = ({ blocked, detected, requests, failed }: AbuseRun): string =>
  `${blocked ? `blocked at ${requests}` : detected ? 'detected only' : 'escaped'}${failed > 0 ? ` (${failed} failed)` : ''}`;

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

export function renderSweep(results: readonly VariantResult[], run: { seed: number; generatedAt: string }): string {
  const find = (axis: Variant['axis'], match: (spec: EnumerationSpec) => boolean): string => {
    const found = results.find((r) => r.variant.axis === axis && match(r.variant.spec));
    return found ? outcome(found.run) : 'not run';
  };
  const unblocked = results.filter((r) => !r.run.blocked).length;
  const sections = [
    '# purple-bench enumeration sweep',
    '> Results from a local test environment against the project demo API, not from production.',
    `Generated ${run.generatedAt}. Seed ${run.seed}. Default policy, one run per variant.`,
    `${unblocked} of ${results.length} variants were never blocked.`,
    '"blocked at N": the session was blocked after N answered requests. "detected only": an incident, but no block. "escaped": neither.',
    `## Pace and valid reads (${PACE_REQUESTS} requests)`,
    table(
      ['One request every', ...VALID_READS.map((v) => v.label)],
      PACES_MS.map((pace) => [`${pace / 1_000} s`, ...VALID_READS.map((v) => find('pace', (s) => s.intervalMs === pace && s.validEvery === v.every))]),
    ),
    `## Volume (one request every ${VOLUME_PACE_MS / 1_000} s, no valid reads)`,
    table(
      ['Requests', 'Result'],
      VOLUMES.map((requests) => [String(requests), find('volume', (s) => s.requests === requests)]),
    ),
  ];
  return `${sections.join('\n\n')}\n`;
}
