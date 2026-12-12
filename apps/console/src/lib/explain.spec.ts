import { describe, expect, it } from 'vitest';
import type { Incident, RuleHit } from '@/server/engine/types';
import { dictionaries } from '@/i18n';
import { blockReason, headline, incidentTitle, latestHits, pointsLabel, sessionJourney } from './explain';

const hit = (rule: RuleHit['rule'], at: string, points = 10): RuleHit => ({ rule, at, points });

const incident = (over: Partial<Incident>): Incident => ({
  id: 1,
  score: 50,
  rules: [],
  action: 'penalize',
  policyVersion: 1,
  createdAt: '2026-01-01T00:02:00.000Z',
  ...over,
});

describe('explaining an incident', () => {
  const rules = [hit('enumeration', '2026-01-01T00:00:00.000Z'), hit('replay', '2026-01-01T00:02:00.000Z')];

  it('separates what just happened from the session history', () => {
    expect(latestHits(rules).map((h) => h.rule)).toEqual(['replay']);
  });

  it('keeps every rule that fired on the same event', () => {
    const same = '2026-01-01T00:02:00.000Z';
    expect(latestHits([hit('enumeration', same), hit('repeatedFailures', same)])).toHaveLength(2);
    expect(latestHits([])).toEqual([]);
  });

  it('names the cost of a hit, and never writes minus zero', () => {
    expect(pointsLabel(10, dictionaries.en)).toBe('−10 points');
    expect(pointsLabel(0, dictionaries.es)).toBe('sin puntos');
  });

  it('says what happened in plain words, from the newest rule only', () => {
    expect(headline(incident({ rules }), dictionaries.en)).toBe('A request that was already used was sent again');
  });

  it('explains an address block, which carries no rules', () => {
    expect(headline(incident({ action: 'block_ip' }), dictionaries.en)).toBe('Several blocked sessions came from the same address');
  });

  it('titles an incident with the rule that just fired and keeps the story as its detail', () => {
    expect(incidentTitle(incident({ rules }), dictionaries.en)).toEqual({ title: 'Replayed proof', detail: 'A request that was already used was sent again' });
  });

  it('titles address and user incidents by their outcome, since they carry no rules', () => {
    expect(incidentTitle(incident({ action: 'block_ip' }), dictionaries.en)).toEqual({ title: 'Address blocked', detail: 'Several blocked sessions came from the same address' });
    expect(incidentTitle(incident({ action: 'restrict_user' }), dictionaries.es).title).toBe(dictionaries.es.actions.restrict_user);
  });

  it('tells how far a session fell and over how long, from 100 and its first and last hit', () => {
    const history = [hit('replay', '2026-01-01T00:00:00.000Z'), hit('enumeration', '2026-01-01T00:34:00.000Z')];
    expect(sessionJourney(incident({ score: 15, rules: history }))).toEqual({ lost: 85, spanSeconds: 2040 });
  });

  it('has no span for a single hit, and never loses a negative amount', () => {
    expect(sessionJourney(incident({ score: 70, rules: [hit('replay', '2026-01-01T00:00:00.000Z')] }))).toEqual({ lost: 30, spanSeconds: 0 });
    expect(sessionJourney(incident({ score: 120 })).lost).toBe(0);
  });
});

describe('the reason for a block', () => {
  it('puts the engine’s password-spraying reason in words, in both languages', () => {
    expect(blockReason('login_spraying', dictionaries.en)).toBe(dictionaries.en.blocks.loginSpraying);
    expect(blockReason('login_spraying', dictionaries.es)).toBe(dictionaries.es.blocks.loginSpraying);
    expect(blockReason('typed by a person', dictionaries.en)).toBeUndefined();
  });
});
