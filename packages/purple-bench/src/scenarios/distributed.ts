import { ATTACKER_EMAIL, type DemoData } from '../adapters/seed-users.js';
import type { AbuseRun, EnumerationSpec } from './abuse.js';

/**
 * One enumeration split over several sessions that run at the same time. The engine counts per session, so this
 * maps how thin an attacker has to spread to stay under its thresholds. Everything comes from one address, the
 * best case for the defender: IP blocks can still add up. It measures, it does not gate.
 */
const ORDERS = 24;
const PACE_MS = 250;
const SESSIONS = [1, 2, 3, 4, 6];

export interface Split {
  readonly sessions: number;
  /** All sessions on the attacker's account, or each on a different (taken over) account. */
  readonly accounts: 'one' | 'separate';
}

export interface SplitResult {
  readonly variant: Split;
  /** One per session. */
  readonly runs: readonly AbuseRun[];
}

export function distributedVariants(): Split[] {
  return [
    ...SESSIONS.map((sessions): Split => ({ sessions, accounts: 'one' })),
    // With a single session both cases are the same run.
    ...SESSIONS.filter((n) => n > 1).map((sessions): Split => ({ sessions, accounts: 'separate' })),
  ];
}

export interface SessionPlan {
  readonly email: string;
  readonly targets: readonly number[];
  readonly spec: EnumerationSpec;
}

export function sessionPlans({ sessions, accounts }: Split, data: DemoData): SessionPlan[] {
  const emails = Array.from({ length: sessions }, (_, i) => (accounts === 'one' || i === 0 ? ATTACKER_EMAIL : data.users[i - 1]!));
  const owned = new Set(emails.flatMap((email) => data.ordersByEmail.get(email) ?? []));
  const targets: number[] = [];
  for (let id = 1; targets.length < ORDERS; id++) if (!owned.has(id)) targets.push(id);
  const share = ORDERS / sessions;
  return emails.map((email, i) => {
    const mine = targets.slice(i * share, (i + 1) * share);
    return {
      email,
      targets: mine,
      spec: {
        kind: 'enumeration',
        id: `distributed-${accounts}-${sessions}-${i + 1}`,
        runs: 1,
        requests: mine.length,
        intervalMs: PACE_MS,
        order: 'sequential',
        validEvery: 0,
        targets: mine,
      },
    };
  });
}

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const outcome = ({ runs }: SplitResult): string => {
  const sum = (value: (run: AbuseRun) => number) => runs.reduce((total, run) => total + value(run), 0);
  const failed = sum((r) => r.failed);
  return `${sum((r) => r.anomalous)} of ${ORDERS}, ${sum((r) => Number(r.blocked))} of ${runs.length} blocked${failed > 0 ? ` (${failed} failed)` : ''}`;
};

export function renderDistributed(results: readonly SplitResult[], run: { seed: number; generatedAt: string }): string {
  const cell = (sessions: number, accounts: Split['accounts']): string => {
    if (sessions === 1 && accounts === 'separate') return 'same as one account';
    const found = results.find((r) => r.variant.sessions === sessions && r.variant.accounts === accounts);
    return found ? outcome(found) : 'not run';
  };
  const sections = [
    '# purple-bench distributed enumeration',
    '> Results from a local test environment against the project demo API, not from production.',
    `Generated ${run.generatedAt}. Seed ${run.seed}. Default policy, one run per variant.`,
    `${ORDERS} orders of other users, split evenly over sessions that run at once, one request every ${PACE_MS / 1_000} s each, all from one IP.`,
    'Each cell: orders the attacker got to probe, and sessions that were blocked.',
    table(
      ['Sessions', 'Orders each', 'One account', 'A different account each'],
      SESSIONS.map((n) => [String(n), String(ORDERS / n), cell(n, 'one'), cell(n, 'separate')]),
    ),
  ];
  return `${sections.join('\n\n')}\n`;
}
