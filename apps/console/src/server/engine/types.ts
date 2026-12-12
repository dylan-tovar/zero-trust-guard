/** What the engine's /internal API returns. Dates arrive as ISO strings. Written by hand from apps/risk-engine, not imported. */

export const RULE_NAMES = ['replay', 'enumeration', 'repeatedFailures', 'networkChange', 'rateAbuse', 'accountEnumeration', 'resourceWalk', 'privilegeProbing'] as const;
export type RuleName = (typeof RULE_NAMES)[number];

export type IncidentAction = 'penalize' | 'block_session' | 'block_ip' | 'restrict_user';
export const INCIDENT_ACTIONS: readonly IncidentAction[] = ['penalize', 'block_session', 'block_ip', 'restrict_user'];

export interface RuleHit {
  rule: RuleName;
  points: number;
  at: string;
  /** Built from attacker-controlled data (paths, user agents): show it as text only. */
  detail?: Record<string, unknown>;
}

export interface Incident {
  id: number;
  sid?: string;
  ip?: string;
  /** The user an account restriction applies to. */
  userId?: string;
  score: number;
  rules: RuleHit[];
  action: IncidentAction;
  policyVersion: number;
  createdAt: string;
}

export type BlockKind = 'session' | 'ip' | 'user';

export interface Block {
  id: number;
  kind: BlockKind;
  value: string;
  source: 'engine' | 'manual';
  reason: string;
  operator: string | null;
  incidentId: number | null;
  createdAt: string;
  expiresAt: string;
}

export interface RuleSettings {
  enabled: boolean;
  points: number;
  threshold: number;
  windowSeconds: number;
}

export interface Thresholds {
  blockBelow: number;
  revocationBlockSeconds: number;
  scoreTtlSeconds: number;
  recoveryPoints: number;
  recoveryIntervalSeconds: number;
  ipBlockSessions: number;
  ipBlockMinShare: number;
  ipBlockMaxAccounts: number;
  ipBlockWindowSeconds: number;
  ipBlockSeconds: number;
  userBlockSessions: number;
  userBlockWindowSeconds: number;
  userRestrictedScore: number;
  userRestrictedSeconds: number;
  dedupeTtlSeconds: number;
  loginSprayAccounts: number;
  loginSprayWindowSeconds: number;
  loginStuffingIps: number;
  loginStuffingWindowSeconds: number;
}

export interface PolicyContent {
  rules: Record<RuleName, RuleSettings>;
  thresholds: Thresholds;
  allowlist: { ips: string[] };
}

export interface Policy extends PolicyContent {
  version: number;
  author: string;
  reason: string | null;
  createdAt: string;
}

export interface Allowlist {
  version: number;
  ips: string[];
}

export interface AuditRecord {
  seq: number;
  ts: string;
  actor: string;
  action: string;
  content: unknown;
  prevHash: string;
  hash: string;
}

export interface ChainFailure {
  kind: 'gap' | 'bad_genesis' | 'broken_link' | 'bad_hash' | 'anchor_mismatch' | 'anchor_ahead';
  seq: number;
  message: string;
}

export interface ChainReport {
  ok: boolean;
  records: number;
  anchors: number;
  failures: ChainFailure[];
}

export interface Page<T> {
  items: T[];
  nextBefore?: number;
}
