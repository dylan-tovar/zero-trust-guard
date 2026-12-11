import type { Policy } from '../adapters/engine-api.js';
import { buildMetrics, percentile, type Metric } from '../domain/metrics.js';
import type { AbuseRun } from '../scenarios/abuse.js';
import type { LegitResult } from '../domain/legit-behavior.js';
import type { RejectionResult } from '../scenarios/rejections.js';

export type Group = 'tuning' | 'reserved' | 'known-false-negative';

export interface AbuseResult {
  readonly id: string;
  readonly group: Group;
  readonly runs: readonly AbuseRun[];
}

export interface LatencyResult {
  readonly withSdkP95Ms: number;
  readonly withoutSdkP95Ms: number;
  readonly requestsPerMode: number;
}

export interface ReportInput {
  readonly generatedAt: string;
  readonly config: {
    seed: number;
    mode: string;
    sdkVersion: string;
    engineVersion: string;
    k6Version: string | null;
    machine: string;
    suite: string;
    /** The scenarios as they ran, so a run can be repeated. */
    scenarios?: unknown;
  };
  readonly policy: Policy;
  readonly legit: LegitResult;
  readonly rejections: readonly RejectionResult[];
  readonly abuse: readonly AbuseResult[];
  readonly latency: LatencyResult | undefined;
  readonly engineStats: Record<string, number>;
}

export interface Report extends ReportInput {
  readonly environment: string;
  readonly metrics: readonly Metric[];
}

const ENVIRONMENT = 'Results from a local test environment against the project demo API, not from production.';

export function buildReport(input: ReportInput): Report {
  const measured = input.rejections.filter((r) => r.id !== 'tamper');
  const reserved = input.abuse.filter((a) => a.group === 'reserved').flatMap((a) => a.runs);
  const abusive = input.abuse.filter((a) => a.group !== 'known-false-negative').flatMap((a) => a.runs);
  return {
    ...input,
    environment: ENVIRONMENT,
    metrics: buildMetrics({
      rejections: {
        attempts: measured.reduce((sum, r) => sum + r.attempts, 0),
        rejected: measured.reduce((sum, r) => sum + r.rejected, 0),
      },
      detection: { runs: reserved.length, detected: reserved.filter((r) => r.detected).length },
      falsePositives: { users: input.legit.users, affected: input.legit.affected },
      latency: input.latency,
      timesToBlockMs: abusive.map((r) => r.timeToBlockMs),
    }),
  };
}

const table = (header: readonly string[], rows: readonly (readonly (string | number)[])[]): string =>
  [header, header.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const value = (metric: Metric): string => (metric.value === null ? 'n/a' : `${metric.value} ${metric.unit}`);

const median = (values: readonly (number | null)[]): string => {
  const known = values.filter((v): v is number => v !== null);
  return percentile(known, 50)?.toString() ?? 'n/a';
};

function abuseTable(results: readonly AbuseResult[]): string {
  if (results.length === 0) return 'Not run.';
  return table(
    ['Scenario', 'Runs', 'Failed requests', 'Detected', 'Blocked', 'p95 to block (ms)', 'Rules', 'Median ms: event / evaluation / incident'],
    results.map(({ id, runs }) => [
      id,
      runs.length,
      // Reports written before this field existed have none.
      runs.reduce((sum, r) => sum + (r.failed ?? 0), 0),
      runs.filter((r) => r.detected).length,
      runs.filter((r) => r.blocked).length,
      percentile(runs.flatMap((r) => (r.timeToBlockMs === null ? [] : [r.timeToBlockMs])), 95) ?? 'n/a',
      [...new Set(runs.flatMap((r) => r.rules))].sort().join(', ') || 'none',
      [
        median(runs.map((r) => r.stagesMs.event)),
        median(runs.map((r) => r.stagesMs.evaluation)),
        median(runs.map((r) => r.stagesMs.incident)),
      ].join(' / '),
    ]),
  );
}

function beforeAndAfter(report: Report, baseline: Report): string {
  const metrics = report.metrics.map((metric) => {
    const before = baseline.metrics.find((m) => m.id === metric.id);
    return [metric.name, before ? value(before) : 'n/a', value(metric)];
  });
  const summary = (result: AbuseResult | undefined) =>
    result ? `${result.runs.filter((r) => r.detected).length}/${result.runs.length} detected, ${result.runs.filter((r) => r.blocked).length} blocked` : 'not run';
  const scenarios = report.abuse.map((a) => [a.id, summary(baseline.abuse.find((b) => b.id === a.id)), summary(a)]);
  return [
    '## Before and after',
    `Baseline of ${baseline.generatedAt}, policy v${baseline.policy.version}: \`${JSON.stringify({ rules: baseline.policy.rules, thresholds: baseline.policy.thresholds })}\``,
    table(['Metric', 'Before', 'After'], metrics),
    table(['Scenario', 'Before', 'After'], scenarios),
  ].join('\n\n');
}

export function renderMarkdown(report: Report, baseline?: Report): string {
  const { config, policy, legit, latency } = report;
  const group = (g: Group) => abuseTable(report.abuse.filter((a) => a.group === g));
  const sections = [
    '# purple-bench report',
    `> ${report.environment}`,
    `Generated ${report.generatedAt}.`,
    '## Metrics',
    table(['Metric', 'Goal', 'Result', 'Status', 'Sample'], report.metrics.map((m) => [m.name, m.goal, value(m), m.status, m.sample])),
    '## Legitimate traffic',
    `${legit.users} users, ${legit.requests} requests, ${legit.affected} users affected. Refusals: ${JSON.stringify(legit.refusals)}.`,
    `Requests for another user's order that were served: ${legit.exposed}.`,
    table(['Profile', 'Users', 'Affected'], Object.entries(legit.profiles).map(([profile, p]) => [profile, p.users, p.affected])),
    '## Rejection scenarios',
    table(['Scenario', 'Attempts', 'Rejected as expected', 'Answers'], report.rejections.map((r) => [r.id, r.attempts, r.rejected, JSON.stringify(r.answers)])),
    '## Tuning scenarios',
    group('tuning'),
    '## Reserved scenarios',
    group('reserved'),
    '## Known false negatives',
    'Built to stay under the thresholds; they are expected to escape.',
    group('known-false-negative'),
    ...(baseline ? [beforeAndAfter(report, baseline)] : []),
    '## Configuration',
    table(
      ['Setting', 'Value'],
      [
        ['Suite', config.suite],
        ['Seed', config.seed],
        ['SDK mode', config.mode],
        ['SDK version', config.sdkVersion],
        ['Engine version', config.engineVersion],
        ['k6 version', config.k6Version ?? 'not available'],
        ['Machine', config.machine],
        ['Latency requests per mode', latency?.requestsPerMode ?? 'n/a'],
        ['Engine events', JSON.stringify(report.engineStats)],
        ['Policy version', policy.version],
      ],
    ),
    `\`\`\`json\n${JSON.stringify({ rules: policy.rules, thresholds: policy.thresholds, allowlist: policy.allowlist }, null, 2)}\n\`\`\``,
    '## Limits of these results',
    [
      '- The seed fixes the schedule and the choices; keys, session ids and proof ids are random.',
      '- All simulated users share one IP, and every run (and every group of legitimate users) starts from clean Redis state, so cross-run IP blocks are not measured.',
      '- The attacks were written by the same project as the rules; only the reserved scenarios say something about unseen variants.',
    ].join('\n'),
  ];
  return `${sections.join('\n\n')}\n`;
}
