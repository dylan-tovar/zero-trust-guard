import { describe, expect, it } from 'vitest';
import { buildReport, renderMarkdown, type ReportInput } from './report.js';

const run = { detected: true, blocked: false, timeToBlockMs: null, requests: 60, anomalous: 60, failed: 0, rules: ['enumeration'], stagesMs: { event: null, evaluation: 40, incident: 45 } };

const input: ReportInput = {
  generatedAt: '2026-12-07T00:00:00.000Z',
  config: { seed: 7, mode: 'full', sdkVersion: '0.1.0', engineVersion: '0.2.0', k6Version: null, machine: 'test', suite: 'all' },
  policy: { version: 1, rules: { replay: { points: 50 } }, thresholds: { blockBelow: 20 }, allowlist: { ips: [] } },
  legit: { users: 30, affected: 0, exposed: 0, requests: 600, refusals: {}, profiles: { reload: { users: 3, affected: 0 } } },
  rejections: [
    { id: 'replay', attempts: 10, rejected: 10, answers: { '401 replay': 10 } },
    { id: 'stolen-token', attempts: 30, rejected: 30, answers: {} },
    { id: 'tamper', attempts: 30, rejected: 0, answers: {} },
  ],
  abuse: [
    { id: 'enumeration-tuning', group: 'tuning', runs: [run, { ...run, blocked: true, timeToBlockMs: 900 }] },
    { id: 'enumeration-reserved-mixed', group: 'reserved', runs: [{ ...run, detected: false }] },
    { id: 'enumeration-slow', group: 'known-false-negative', runs: [{ ...run, detected: false }] },
  ],
  latency: undefined,
  engineStats: { received: 10, dropped: 0 },
};

describe('buildReport', () => {
  const metrics = Object.fromEntries(buildReport(input).metrics.map((m) => [m.id, m]));

  it('counts only replay and stolen token as rejections', () => {
    expect(metrics.rejection!.sample).toBe('40/40 attempts');
  });

  it('measures detection on reserved scenarios only', () => {
    expect(metrics.detection!.sample).toBe('0/1 runs');
  });

  it('takes time to block from every abusive run, blocked or not, never from known false negatives', () => {
    expect([metrics.timeToBlock!.sample, metrics.timeToBlock!.status]).toEqual(['1/3 runs blocked', 'missed']);
  });

  it('leaves detection unmeasured when no reserved scenario ran', () => {
    const tuningOnly = buildReport({ ...input, abuse: [input.abuse[0]!] });
    expect(tuningOnly.metrics.find((m) => m.id === 'detection')!.status).toBe('not measured');
  });
});

describe('renderMarkdown', () => {
  const markdown = renderMarkdown(buildReport(input));

  it('says it is a test environment and shows the configuration used', () => {
    expect(markdown).toContain('test environment');
    for (const text of ['0.1.0', '0.2.0', 'Seed | 7', 'blockBelow', 'replay']) expect(markdown).toContain(text);
  });

  it('shows how each kind of legitimate user fared', () => {
    expect(markdown).toContain('| reload | 3 | 0 |');
  });

  it("says how many requests for another user's order were served", () => {
    expect(markdown).toContain("Requests for another user's order that were served: 0.");
  });

  it('separates tuning, reserved and known false negatives', () => {
    for (const heading of ['## Tuning scenarios', '## Reserved scenarios', '## Known false negatives']) expect(markdown).toContain(heading);
  });

  it('adds a before and after table when there is a baseline', () => {
    const before = buildReport({ ...input, legit: { ...input.legit, affected: 3 } });
    expect(markdown).not.toContain('## Before and after');
    expect(renderMarkdown(buildReport(input), before)).toMatch(/## Before and after[\s\S]*False positives \| 10 % \| 0 %/);
  });
});
