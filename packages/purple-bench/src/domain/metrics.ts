export type MetricId = 'rejection' | 'detection' | 'falsePositives' | 'latency' | 'timeToBlock';
export type MetricStatus = 'met' | 'missed' | 'not measured';

export interface Metric {
  readonly id: MetricId;
  readonly name: string;
  readonly goal: string;
  readonly unit: '%' | 'ms';
  readonly value: number | null;
  readonly status: MetricStatus;
  /** What the value was computed from. */
  readonly sample: string;
}

export interface MetricInput {
  /** Replay and stolen-token attempts, and how many got the expected 401. */
  readonly rejections: { attempts: number; rejected: number };
  /** Burst and enumeration runs, and how many raised an incident or a block. */
  readonly detection: { runs: number; detected: number };
  /** Legitimate users, and how many had a request refused or a session blocked. */
  readonly falsePositives: { users: number; affected: number };
  readonly latency: { withSdkP95Ms: number; withoutSdkP95Ms: number } | undefined;
  /** One entry per abusive run; null when it never blocked. */
  readonly timesToBlockMs: readonly (number | null)[];
}

/** Nearest-rank percentile; undefined without samples. */
export function percentile(values: readonly number[], p: number): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const round = (value: number): number => Math.round(value * 100) / 100;
const ratio = (part: number, total: number): number | null => (total === 0 ? null : round((part / total) * 100));

export function buildMetrics(input: MetricInput): Metric[] {
  const metric = (
    base: Pick<Metric, 'id' | 'name' | 'goal' | 'unit' | 'sample'>,
    value: number | null,
    meets: (value: number) => boolean,
  ): Metric => ({ ...base, value, status: value === null ? 'not measured' : meets(value) ? 'met' : 'missed' });

  const { rejections, detection, falsePositives, latency, timesToBlockMs } = input;
  // A run that never blocked took forever, not no time: leaving it out would reward not blocking.
  const timeToBlock = percentile(timesToBlockMs.map((ms) => ms ?? Infinity), 95);
  const blocked = timesToBlockMs.filter((ms) => ms !== null).length;

  return [
    metric(
      { id: 'rejection', name: 'Replay and stolen-token rejection', goal: '100 %', unit: '%', sample: `${rejections.rejected}/${rejections.attempts} attempts` },
      ratio(rejections.rejected, rejections.attempts),
      (v) => v === 100,
    ),
    metric(
      { id: 'detection', name: 'Burst and enumeration detection', goal: '>= 90 % on reserved scenarios', unit: '%', sample: `${detection.detected}/${detection.runs} runs` },
      ratio(detection.detected, detection.runs),
      (v) => v >= 90,
    ),
    metric(
      { id: 'falsePositives', name: 'False positives', goal: '< 1 %', unit: '%', sample: `${falsePositives.affected}/${falsePositives.users} users` },
      ratio(falsePositives.affected, falsePositives.users),
      (v) => v < 1,
    ),
    metric(
      {
        id: 'latency',
        name: 'Latency added by the SDK (p95)',
        goal: '< 15 ms locally',
        unit: 'ms',
        sample: latency ? `p95 ${latency.withSdkP95Ms} ms with, ${latency.withoutSdkP95Ms} ms without` : 'no k6 run',
      },
      latency ? round(latency.withSdkP95Ms - latency.withoutSdkP95Ms) : null,
      (v) => v < 15,
    ),
    {
      id: 'timeToBlock',
      name: 'Time to block (p95)',
      goal: '< 2000 ms',
      unit: 'ms',
      sample: `${blocked}/${timesToBlockMs.length} runs blocked`,
      value: timeToBlock === undefined || timeToBlock === Infinity ? null : round(timeToBlock),
      status: timeToBlock === undefined ? 'not measured' : timeToBlock < 2000 ? 'met' : 'missed',
    },
  ];
}
