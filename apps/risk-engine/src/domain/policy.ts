import { isIP } from 'node:net';
export const RULE_NAMES = ['replay', 'enumeration', 'repeatedFailures', 'networkChange', 'rateAbuse', 'accountEnumeration', 'resourceWalk', 'privilegeProbing'] as const;
export type RuleName = (typeof RULE_NAMES)[number];
/** What a window signal is kept under: a rule, or a check that is not a rule because it takes no session's points. */
export type SignalName = RuleName | 'loginSpray' | 'loginStuffing';

export interface RuleSettings {
  readonly enabled: boolean;
  /** Points taken from the score each time the rule fires. */
  readonly points: number;
  /** Events (or distinct resources, or streak length) that fire the rule within its window. */
  readonly threshold: number;
  readonly windowSeconds: number;
}

export interface Thresholds {
  /** A score below this blocks and revokes the session. */
  readonly blockBelow: number;
  /** How long a revocation block lasts: at least the refresh token's lifetime. */
  readonly revocationBlockSeconds: number;
  /** How long the score survives without activity. A session that outlives it would start over at 100. */
  readonly scoreTtlSeconds: number;
  readonly recoveryPoints: number;
  readonly recoveryIntervalSeconds: number;
  /**
   * An IP is blocked only when this many from it were blocked within the window: distinct users when
   * `ipBlockMinShare` is on (a session without a user counts as one), distinct sessions otherwise.
   */
  readonly ipBlockSessions: number;
  /** Percentage of the users seen from the IP that must be bad to block it. 0 switches the check off. */
  readonly ipBlockMinShare: number;
  /** This many bad users block the IP however many good ones share it. 0 means no such limit. */
  readonly ipBlockMaxAccounts: number;
  readonly ipBlockWindowSeconds: number;
  readonly ipBlockSeconds: number;
  /** An account is restricted when this many of its sessions were blocked within the window. 0 switches it off. */
  readonly userBlockSessions: number;
  readonly userBlockWindowSeconds: number;
  /** The highest score a restricted account's sessions can have. */
  readonly userRestrictedScore: number;
  readonly userRestrictedSeconds: number;
  /** How long an event id is remembered to drop repeats. */
  readonly dedupeTtlSeconds: number;
  /**
   * An address is blocked for `ipBlockSeconds` when this many different accounts fail to sign in from it within
   * `loginSprayWindowSeconds`: password spraying. 0 switches the check off.
   */
  readonly loginSprayAccounts: number;
  readonly loginSprayWindowSeconds: number;
  /**
   * An account is reported when this many different addresses fail to sign in as it within
   * `loginStuffingWindowSeconds`: credential stuffing. Only reported, never blocked: blocking the account would let
   * an attacker lock its owner out. 0 switches the check off.
   */
  readonly loginStuffingIps: number;
  readonly loginStuffingWindowSeconds: number;
}

export interface Allowlist {
  /** Events from these IPs are counted but never scored. */
  readonly ips: readonly string[];
}

/** What an operator can change; a stored policy adds its version, author and date. */
export interface PolicyContent {
  readonly rules: Readonly<Record<RuleName, RuleSettings>>;
  readonly thresholds: Thresholds;
  readonly allowlist: Allowlist;
}

export interface Policy extends PolicyContent {
  readonly version: number;
  readonly author: string;
  /** Why this version was published; empty for the engine's own first one. */
  readonly reason: string | null;
  readonly createdAt: Date;
}

/**
 * Calibrated with purple-bench's tuning scenarios (docs/bench). Enumeration or rate abuse plus repeated failures
 * blocks within seconds; a single signal only lowers the score. They apply to a new database: a stored policy
 * is never rewritten.
 */
export const DEFAULT_POLICY: PolicyContent = {
  rules: {
    replay: { enabled: true, points: 50, threshold: 1, windowSeconds: 60 },
    enumeration: { enabled: true, points: 60, threshold: 8, windowSeconds: 60 },
    repeatedFailures: { enabled: true, points: 25, threshold: 8, windowSeconds: 60 },
    networkChange: { enabled: true, points: 10, threshold: 1, windowSeconds: 300 },
    rateAbuse: { enabled: true, points: 65, threshold: 10, windowSeconds: 60 },
    // Enough to block on its own: it already needs the account and the session to both be walking identifiers.
    accountEnumeration: { enabled: true, points: 85, threshold: 12, windowSeconds: 60 },
    // Observes only: a legitimate user who lists a lot reads many resources too. It takes points once an operator sets them.
    resourceWalk: { enabled: true, points: 0, threshold: 30, windowSeconds: 60 },
    // Refused on sensitive routes is a stronger signal than on any: far fewer are needed, but it takes less than a block.
    privilegeProbing: { enabled: true, points: 40, threshold: 3, windowSeconds: 60 },
  },
  thresholds: {
    blockBelow: 20,
    revocationBlockSeconds: 604_800,
    scoreTtlSeconds: 604_800,
    recoveryPoints: 5,
    recoveryIntervalSeconds: 60,
    ipBlockSessions: 3,
    ipBlockMinShare: 50,
    ipBlockMaxAccounts: 20,
    ipBlockWindowSeconds: 3600,
    ipBlockSeconds: 3600,
    userBlockSessions: 3,
    userBlockWindowSeconds: 86_400,
    userRestrictedScore: 50,
    userRestrictedSeconds: 86_400,
    dedupeTtlSeconds: 3600,
    loginSprayAccounts: 10,
    loginSprayWindowSeconds: 60,
    loginStuffingIps: 10,
    loginStuffingWindowSeconds: 60,
  },
  allowlist: { ips: [] },
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Rules added after the first release. A stored policy may predate them. */
const ADDED_RULES = ['rateAbuse', 'accountEnumeration', 'resourceWalk', 'privilegeProbing'] as const satisfies readonly RuleName[];

/**
 * Fills a rule a stored policy predates, switched off: an upgrade must neither stop the engine nor start
 * scoring with something no operator chose. Only for reading; publishing still requires every rule.
 */
export function completeStoredRules(rules: unknown): unknown {
  if (!isObject(rules)) return rules;
  const complete: Record<string, unknown> = { ...rules };
  for (const name of ADDED_RULES) complete[name] ??= { ...DEFAULT_POLICY.rules[name], enabled: false };
  return complete;
}

/** Settings added after the first release, with the value that keeps them switched off. */
const ADDED_THRESHOLDS = {
  ipBlockMinShare: 0,
  ipBlockMaxAccounts: DEFAULT_POLICY.thresholds.ipBlockMaxAccounts,
  userBlockSessions: 0,
  userBlockWindowSeconds: DEFAULT_POLICY.thresholds.userBlockWindowSeconds,
  userRestrictedScore: DEFAULT_POLICY.thresholds.userRestrictedScore,
  userRestrictedSeconds: DEFAULT_POLICY.thresholds.userRestrictedSeconds,
  loginSprayAccounts: 0,
  loginSprayWindowSeconds: DEFAULT_POLICY.thresholds.loginSprayWindowSeconds,
  loginStuffingIps: 0,
  loginStuffingWindowSeconds: DEFAULT_POLICY.thresholds.loginStuffingWindowSeconds,
} satisfies Partial<Thresholds>;

/** Like `completeStoredRules`, for thresholds a stored policy predates. */
export function completeStoredThresholds(thresholds: unknown): unknown {
  return isObject(thresholds) ? { ...ADDED_THRESHOLDS, ...thresholds } : thresholds;
}

/** Checks a policy before it is stored or used. Returns every problem found; empty means valid. */
export function validatePolicyContent(input: unknown): string[] {
  const problems: string[] = [];
  if (!isObject(input)) return ['policy must be an object'];
  const { rules, thresholds, allowlist } = input;
  // An unknown key is a typo the engine would silently ignore: refuse it instead of storing it.
  const unknown = (value: unknown, allowed: readonly string[], path: string) => {
    if (!isObject(value)) return;
    for (const key of Object.keys(value)) if (!allowed.includes(key)) problems.push(`${path}.${key} is not a known setting`);
  };
  unknown(rules, RULE_NAMES, 'rules');
  if (isObject(rules)) for (const name of RULE_NAMES) unknown(rules[name], ['enabled', 'points', 'threshold', 'windowSeconds'], `rules.${name}`);
  unknown(thresholds, Object.keys(DEFAULT_POLICY.thresholds), 'thresholds');
  unknown(allowlist, ['ips'], 'allowlist');

  if (!isObject(rules)) problems.push('rules must be an object');
  else {
    for (const name of RULE_NAMES) {
      const r = rules[name];
      if (!isObject(r)) {
        problems.push(`rules.${name} is missing`);
        continue;
      }
      if (typeof r.enabled !== 'boolean') problems.push(`rules.${name}.enabled must be a boolean`);
      if (!isInt(r.points, 0, 100)) problems.push(`rules.${name}.points must be an integer from 0 to 100`);
      if (!isInt(r.threshold, 1)) problems.push(`rules.${name}.threshold must be an integer of at least 1`);
      if (!isInt(r.windowSeconds, 1)) problems.push(`rules.${name}.windowSeconds must be an integer of at least 1`);
    }
  }

  if (!isObject(thresholds)) problems.push('thresholds must be an object');
  else {
    if (!isInt(thresholds.blockBelow, 0, 100)) problems.push('thresholds.blockBelow must be an integer from 0 to 100');
    for (const key of [
      'revocationBlockSeconds',
      'scoreTtlSeconds',
      'recoveryIntervalSeconds',
      'ipBlockWindowSeconds',
      'ipBlockSeconds',
      'userBlockWindowSeconds',
      'userRestrictedSeconds',
      'dedupeTtlSeconds',
      'loginSprayWindowSeconds',
      'loginStuffingWindowSeconds',
    ] as const) {
      if (!isInt(thresholds[key], 1)) problems.push(`thresholds.${key} must be an integer of at least 1`);
    }
    if (!isInt(thresholds.recoveryPoints, 0, 100)) problems.push('thresholds.recoveryPoints must be an integer from 0 to 100');
    if (!isInt(thresholds.ipBlockSessions, 1)) problems.push('thresholds.ipBlockSessions must be an integer of at least 1');
    if (!isInt(thresholds.ipBlockMinShare, 0, 100)) problems.push('thresholds.ipBlockMinShare must be an integer from 0 to 100');
    if (!isInt(thresholds.ipBlockMaxAccounts, 0)) problems.push('thresholds.ipBlockMaxAccounts must be an integer of at least 0');
    if (!isInt(thresholds.userBlockSessions, 0)) problems.push('thresholds.userBlockSessions must be an integer of at least 0');
    if (!isInt(thresholds.loginSprayAccounts, 0)) problems.push('thresholds.loginSprayAccounts must be an integer of at least 0');
    if (!isInt(thresholds.loginStuffingIps, 0)) problems.push('thresholds.loginStuffingIps must be an integer of at least 0');
    if (!isInt(thresholds.userRestrictedScore, 0, 100)) problems.push('thresholds.userRestrictedScore must be an integer from 0 to 100');
  }

  if (!isObject(allowlist) || !Array.isArray(allowlist.ips) || allowlist.ips.some((ip) => typeof ip !== 'string' || isIP(ip) === 0)) {
    problems.push('allowlist.ips must be a list of IP addresses');
  }
  return problems;
}
