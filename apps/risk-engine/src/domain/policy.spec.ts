import { readFileSync } from 'node:fs';
import { DEFAULT_POLICY, completeStoredRules, completeStoredThresholds, validatePolicyContent } from './policy.js';

describe('validatePolicyContent', () => {
  it('keeps the policy file published with the bench results equal to the default', () => {
    const file = new URL('../../../../docs/bench/policy-tuned.json', import.meta.url);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(DEFAULT_POLICY);
  });

  it('accepts the default policy', () => {
    expect(validatePolicyContent(DEFAULT_POLICY)).toEqual([]);
  });

  it('starts with the weights calibrated by purple-bench', () => {
    const { rules } = DEFAULT_POLICY;
    expect([rules.replay.points, rules.enumeration.points, rules.repeatedFailures.points, rules.networkChange.points]).toEqual([
      50, 60, 25, 10,
    ]);
    expect(DEFAULT_POLICY.thresholds.blockBelow).toBe(20);
  });

  it('lists every problem, not just the first', () => {
    const bad = {
      ...DEFAULT_POLICY,
      rules: { ...DEFAULT_POLICY.rules, replay: { enabled: 'yes', points: 150, threshold: 0, windowSeconds: 1.5 } },
      thresholds: { ...DEFAULT_POLICY.thresholds, blockBelow: -1 },
    };
    const problems = validatePolicyContent(bad);
    expect(problems).toHaveLength(5);
    expect(problems.join()).toMatch(/replay\.enabled.*replay\.points.*replay\.threshold.*replay\.windowSeconds.*blockBelow/);
  });

  it('refuses settings it does not know, at every level', () => {
    const bad = {
      rules: { ...DEFAULT_POLICY.rules, replay: { ...DEFAULT_POLICY.rules.replay, extra: 1 }, other: {} },
      thresholds: { ...DEFAULT_POLICY.thresholds, bogus: 1 },
      allowlist: { ips: [], extra: [] },
    };
    expect(validatePolicyContent(bad)).toEqual(
      expect.arrayContaining(['rules.replay.extra is not a known setting', 'rules.other is not a known setting', 'thresholds.bogus is not a known setting', 'allowlist.extra is not a known setting']),
    );
  });

  it('refuses a policy with a missing rule or a malformed allowlist', () => {
    const { enumeration: _removed, ...rest } = DEFAULT_POLICY.rules;
    expect(validatePolicyContent({ ...DEFAULT_POLICY, rules: rest })).toEqual(['rules.enumeration is missing']);
    expect(validatePolicyContent({ ...DEFAULT_POLICY, allowlist: { ips: [''] } })).toHaveLength(1);
    expect(validatePolicyContent({ ...DEFAULT_POLICY, allowlist: { ips: ['office'] } })).toHaveLength(1);
    expect(validatePolicyContent({ ...DEFAULT_POLICY, allowlist: { ips: ['203.0.113.7', '2001:db8::1'] } })).toEqual([]);
    expect(validatePolicyContent(null)).toEqual(['policy must be an object']);
  });
});

describe('completeStoredRules', () => {
  const { rateAbuse: _, ...older } = DEFAULT_POLICY.rules;

  it('loads a policy stored before a rule existed with that rule switched off', () => {
    const rules = completeStoredRules(older);
    expect(rules).toMatchObject({ ...older, rateAbuse: { enabled: false } });
    expect(validatePolicyContent({ ...DEFAULT_POLICY, rules })).toEqual([]);
  });

  it('leaves a missing original rule missing, so the policy is still refused', () => {
    const { replay: __, ...broken } = older;
    expect(validatePolicyContent({ ...DEFAULT_POLICY, rules: completeStoredRules(broken) })).toEqual(['rules.replay is missing']);
  });

  it('loads a policy stored before account memory and the address share existed with both switched off', () => {
    const added = ['userBlockSessions', 'userBlockWindowSeconds', 'userRestrictedScore', 'userRestrictedSeconds', 'ipBlockMinShare', 'ipBlockMaxAccounts'];
    const old = Object.fromEntries(Object.entries(DEFAULT_POLICY.thresholds).filter(([key]) => !added.includes(key)));
    const stored = completeStoredThresholds(old);
    expect(stored).toMatchObject({ userBlockSessions: 0, ipBlockMinShare: 0 });
    expect(validatePolicyContent({ ...DEFAULT_POLICY, thresholds: stored })).toEqual([]);
  });

  it('loads a policy stored before the login spray check existed with it switched off', () => {
    const old = Object.fromEntries(Object.entries(DEFAULT_POLICY.thresholds).filter(([key]) => !key.startsWith('login')));
    const stored = completeStoredThresholds(old);
    expect(stored).toMatchObject({ loginSprayAccounts: 0, loginStuffingIps: 0 });
    expect(validatePolicyContent({ ...DEFAULT_POLICY, thresholds: stored })).toEqual([]);
  });

  it('refuses a login spray threshold that is not a whole number, or a window below one second', () => {
    const bad = { ...DEFAULT_POLICY, thresholds: { ...DEFAULT_POLICY.thresholds, loginSprayAccounts: -1, loginSprayWindowSeconds: 0, loginStuffingIps: -1, loginStuffingWindowSeconds: 0 } };
    expect(validatePolicyContent(bad)).toEqual([
      'thresholds.loginSprayWindowSeconds must be an integer of at least 1',
      'thresholds.loginStuffingWindowSeconds must be an integer of at least 1',
      'thresholds.loginSprayAccounts must be an integer of at least 0',
      'thresholds.loginStuffingIps must be an integer of at least 0',
    ]);
  });

  it('also switches off the account enumeration rule for a policy that predates it', () => {
    const { accountEnumeration: _a, ...previous } = DEFAULT_POLICY.rules;
    expect(completeStoredRules(previous)).toMatchObject({ accountEnumeration: { enabled: false } });
  });

  it('also switches off the resource walk rule for a policy that predates it', () => {
    const { resourceWalk: _w, ...previous } = DEFAULT_POLICY.rules;
    expect(completeStoredRules(previous)).toMatchObject({ resourceWalk: { enabled: false } });
  });

  it('also switches off the privilege probing rule for a policy that predates it', () => {
    const { privilegeProbing: _p, ...previous } = DEFAULT_POLICY.rules;
    expect(completeStoredRules(previous)).toMatchObject({ privilegeProbing: { enabled: false } });
  });

  it('does not let a new policy omit the rule', () => {
    expect(validatePolicyContent({ ...DEFAULT_POLICY, rules: older })).toEqual(['rules.rateAbuse is missing']);
  });
});
