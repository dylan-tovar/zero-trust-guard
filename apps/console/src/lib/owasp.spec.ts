import { describe, expect, it } from 'vitest';
import type { Incident, RuleHit } from '@/server/engine/types';
import { owaspOfBlockReason, owaspOfIncident, OWASP_BY_RULE } from './owasp';

const hit = (rule: RuleHit['rule'], at: string): RuleHit => ({ rule, at, points: 10 });
const incident = (over: Partial<Incident>): Incident => ({ id: 1, score: 50, rules: [], action: 'penalize', policyVersion: 1, createdAt: '2026-01-01T00:02:00.000Z', ...over });

describe('OWASP categories', () => {
  it('tags the rules that look for other people’s data as A01, and the ones about proofs and sessions as A07', () => {
    for (const rule of ['enumeration', 'accountEnumeration', 'resourceWalk', 'privilegeProbing'] as const) expect(OWASP_BY_RULE[rule]).toBe('A01');
    for (const rule of ['replay', 'networkChange'] as const) expect(OWASP_BY_RULE[rule]).toBe('A07');
  });

  it('leaves untagged what is not one of the two: a run of errors, or a flood', () => {
    expect(OWASP_BY_RULE.repeatedFailures).toBeNull();
    expect(OWASP_BY_RULE.rateAbuse).toBeNull();
  });

  it('tags an incident by what just happened, once per category', () => {
    const rules = [hit('replay', '2026-01-01T00:00:00.000Z'), hit('enumeration', '2026-01-01T00:02:00.000Z'), hit('resourceWalk', '2026-01-01T00:02:00.000Z')];
    expect(owaspOfIncident(incident({ rules }))).toEqual(['A01']);
  });

  it('gives an incident of both categories, or of none, the right list', () => {
    const same = '2026-01-01T00:02:00.000Z';
    expect(owaspOfIncident(incident({ rules: [hit('replay', same), hit('enumeration', same)] }))).toEqual(['A01', 'A07']);
    expect(owaspOfIncident(incident({ rules: [hit('rateAbuse', same)] }))).toEqual([]);
    expect(owaspOfIncident(incident({ rules: [] }))).toEqual([]);
  });

  it('tags the block the engine applies to an address that sprays passwords, and nothing typed by a person', () => {
    expect(owaspOfBlockReason('login_spraying')).toBe('A07');
    expect(owaspOfBlockReason('score_below_threshold')).toBeUndefined();
    expect(owaspOfBlockReason('login spraying, by hand')).toBeUndefined();
  });
});
