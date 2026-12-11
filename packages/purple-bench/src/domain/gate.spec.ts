import { describe, expect, it } from 'vitest';
import { gate, type GateInput } from './gate.js';

const good: GateInput = {
  legit: { users: 30, affected: 0, exposed: 0 },
  rejections: [{ id: 'replay', attempts: 3, rejected: 3 }, { id: 'tamper', attempts: 9, rejected: 9 }],
  abuse: [{ id: 'burst-tuning', group: 'tuning', runs: [{ blocked: true }, { blocked: true }] }],
};

describe('gate', () => {
  it('passes a run where everything stable held', () => {
    expect(gate(good)).toEqual([]);
  });

  it('names every regression', () => {
    expect(
      gate({
        legit: { users: 30, affected: 2, exposed: 0 },
        rejections: [{ id: 'replay', attempts: 3, rejected: 2 }],
        abuse: [{ id: 'burst-tuning', group: 'tuning', runs: [{ blocked: true }, { blocked: false }] }],
      }),
    ).toEqual(['replay: 2/3 rejected', 'false positives: 2/30 users', 'burst-tuning: 1/2 runs blocked']);
  });

  it('fails when there was nothing to check', () => {
    expect(gate({ legit: { users: 0, affected: 0, exposed: 0 }, rejections: [], abuse: [] })).toEqual([
      'no rejection attempts',
      'no legitimate users',
      'no tuning runs',
    ]);
  });

  it("fails when another user's order was served", () => {
    expect(gate({ ...good, legit: { ...good.legit, exposed: 3 } })).toEqual(["3 requests for another user's order were served"]);
  });

  it('ignores scenarios outside the tuning group', () => {
    expect(gate({ ...good, abuse: [...good.abuse, { id: 'slow', group: 'known-false-negative', runs: [{ blocked: false }] }] })).toEqual([]);
  });
});
