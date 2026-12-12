import { describe, expect, it } from 'vitest';
import { InputError, MAX_REASON, parseIp, parsePolicyForm, parseReason, parseReleaseTarget, parseTarget, parseTtl, samePolicy } from './operations.ts';
import { RULE_NAMES, type Policy } from './engine/types.ts';

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(entries)) data.set(k, v);
  return data;
};

describe('parseReason', () => {
  it('trims, and refuses nothing, spaces only, or too much', () => {
    expect(parseReason(form({ reason: '  false positive  ' }))).toBe('false positive');
    for (const bad of ['', '   ', 'x'.repeat(MAX_REASON + 1)]) expect(() => parseReason(form({ reason: bad }))).toThrow(InputError);
    expect(() => parseReason(new FormData())).toThrow(/reason/);
    expect(parseReason(form({ reason: 'x'.repeat(MAX_REASON) }))).toHaveLength(MAX_REASON);
  });
});

describe('parseTarget', () => {
  it('accepts a session or an address and nothing else as the kind', () => {
    expect(parseTarget(form({ kind: 'ip', value: ' 10.0.0.1 ' }))).toEqual({ kind: 'ip', value: '10.0.0.1' });
    expect(parseTarget(form({ kind: 'session', value: 'abc' }))).toEqual({ kind: 'session', value: 'abc' });
    for (const kind of ['', 'user', 'IP', '../x']) expect(() => parseTarget(form({ kind, value: 'x' }))).toThrow(InputError);
  });
  it('refuses an empty, long or control-character value', () => {
    for (const value of ['', '  ', 'x'.repeat(201), 'a\nb', 'a\u0000b']) expect(() => parseTarget(form({ kind: 'ip', value }))).toThrow(InputError);
  });
});

describe('parseReleaseTarget', () => {
  it('also accepts a user, keeping the id exactly as it is', () => {
    expect(parseReleaseTarget(form({ kind: 'user', value: ' José Pérez ' }))).toEqual({ kind: 'user', value: ' José Pérez ' });
    expect(parseReleaseTarget(form({ kind: 'ip', value: ' 10.0.0.1 ' }))).toEqual({ kind: 'ip', value: '10.0.0.1' });
  });
  it('counts characters like the engine does, so an id full of emoji can still be lifted', () => {
    expect(parseReleaseTarget(form({ kind: 'user', value: '\u{1F600}'.repeat(256) })).kind).toBe('user');
  });
  it('refuses an empty, long or control-character user id', () => {
    for (const value of ['', 'x'.repeat(257), 'a\nb']) expect(() => parseReleaseTarget(form({ kind: 'user', value }))).toThrow(InputError);
  });
});

describe('parseIp', () => {
  it('accepts v4 and v6 text and refuses anything else', () => {
    for (const ok of ['10.0.0.1', '2001:db8::1', '::1']) expect(parseIp(form({ ip: ok }))).toBe(ok);
    for (const bad of ['', 'localhost', '10.0.0.1/24', '<script>', 'x'.repeat(46), '10.0.0.1 ; drop', '.', '..']) expect(() => parseIp(form({ ip: bad }))).toThrow(InputError);
  });
});

describe('parseTtl', () => {
  it('is hours, optional, between 1 hour and 30 days', () => {
    expect(parseTtl(form({}))).toBeUndefined();
    expect(parseTtl(form({ ttlHours: '' }))).toBeUndefined();
    expect(parseTtl(form({ ttlHours: '2' }))).toBe(7200);
    expect(parseTtl(form({ ttlHours: '720' }))).toBe(720 * 3600);
    for (const bad of ['0', '721', '-1', '1.5', 'abc', '1e3']) expect(() => parseTtl(form({ ttlHours: bad }))).toThrow(InputError);
  });
});

const base: Policy = {
  version: 3,
  author: 'engine',
  reason: null,
  createdAt: '2026-12-07T00:00:00Z',
  rules: Object.fromEntries(RULE_NAMES.map((n) => [n, { enabled: true, points: 10, threshold: 2, windowSeconds: 60 }])) as Policy['rules'],
  thresholds: { blockBelow: 20, revocationBlockSeconds: 604800, scoreTtlSeconds: 604800, recoveryPoints: 5, recoveryIntervalSeconds: 60, ipBlockSessions: 3, ipBlockMinShare: 50, ipBlockMaxAccounts: 20, ipBlockWindowSeconds: 3600, ipBlockSeconds: 3600, userBlockSessions: 3, userBlockWindowSeconds: 86400, userRestrictedScore: 50, userRestrictedSeconds: 86400, dedupeTtlSeconds: 3600, loginSprayAccounts: 10, loginSprayWindowSeconds: 60, loginStuffingIps: 10, loginStuffingWindowSeconds: 60 },
  allowlist: { ips: ['10.0.0.9'] },
};

function policyForm(overrides: Record<string, string> = {}, off: string[] = []) {
  const entries: Record<string, string> = {};
  for (const n of RULE_NAMES) {
    if (!off.includes(n)) entries[`rules.${n}.enabled`] = 'on';
    entries[`rules.${n}.points`] = '10';
    entries[`rules.${n}.threshold`] = '2';
    entries[`rules.${n}.windowSeconds`] = '60';
  }
  for (const [k, v] of Object.entries(base.thresholds)) entries[`thresholds.${k}`] = String(v);
  return form({ ...entries, ...overrides });
}

describe('parsePolicyForm', () => {
  it('reads every number, an unchecked rule as off, and keeps the allowlist it was editing', () => {
    const policy = parsePolicyForm(policyForm({ 'rules.replay.points': '70', 'thresholds.blockBelow': '30' }, ['networkChange']), base);
    expect(policy.rules.replay.points).toBe(70);
    expect(policy.rules.networkChange.enabled).toBe(false);
    expect(policy.rules.enumeration.enabled).toBe(true);
    expect(policy.thresholds.blockBelow).toBe(30);
    expect(policy.allowlist.ips).toEqual(['10.0.0.9']);
  });

  it('ignores an allowlist sent in the form: that is edited on its own screen', () => {
    expect(parsePolicyForm(policyForm({ 'allowlist.ips': '1.2.3.4' }), base).allowlist.ips).toEqual(['10.0.0.9']);
  });

  it.each(['', '-1', '1.5', 'abc', '1e3', ' ', '9999999999'])('refuses %j as a number', (bad) => {
    expect(() => parsePolicyForm(policyForm({ 'rules.replay.points': bad }), base)).toThrow(/replay: points must be a whole number/);
    expect(() => parsePolicyForm(policyForm({ 'thresholds.blockBelow': bad }), base)).toThrow(/Block below must be a whole number/);
  });

  it('knows when nothing changed', () => {
    const same = parsePolicyForm(policyForm(), base);
    expect(samePolicy(same, base)).toBe(true);
    expect(samePolicy(parsePolicyForm(policyForm({ 'thresholds.blockBelow': '21' }), base), base)).toBe(false);
  });
});
