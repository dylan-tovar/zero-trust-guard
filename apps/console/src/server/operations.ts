import type { BlockKind, Policy, PolicyContent, RuleName, RuleSettings, Thresholds } from './engine/types.ts';
import { RULE_NAMES } from './engine/types.ts';

/** The operator typed something the console will not send. The message is for them. */
export class InputError extends Error {}

export const MAX_REASON = 500;
const MAX_VALUE = 200;
const MAX_USER_ID = 256;
const MIN_TTL = 60;
const MAX_TTL = 30 * 24 * 3600;

export function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

const hasControlCharacters = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
};

/** Why the operator is doing this. Mandatory: it is what the audit log will show next to their name. */
export function parseReason(form: FormData): string {
  const reason = field(form, 'reason').trim();
  if (reason.length === 0) throw new InputError('Write a reason: it goes into the audit log next to your name.');
  if (reason.length > MAX_REASON) throw new InputError(`The reason is too long (${MAX_REASON} characters at most).`);
  return reason;
}

export function parseTarget(form: FormData): { kind: Exclude<BlockKind, 'user'>; value: string } {
  const kind = field(form, 'kind');
  if (kind !== 'session' && kind !== 'ip') throw new InputError('Choose whether to block a session or an address.');
  const value = field(form, 'value').trim();
  if (value.length === 0) throw new InputError(kind === 'ip' ? 'Write the address.' : 'Write the session id.');
  if (value.length > MAX_VALUE || hasControlCharacters(value)) throw new InputError('That value is not valid.');
  return { kind, value };
}

/** What an operator can lift: also an account restriction, which only the engine creates. */
export function parseReleaseTarget(form: FormData): { kind: BlockKind; value: string } {
  if (field(form, 'kind') !== 'user') return parseTarget(form);
  // Length in code points, as the engine counts it.
  // Not trimmed: the user id comes from the application's tokens and may start or end with a space.
  const value = field(form, 'value');
  if (value.length === 0 || Array.from(value).length > MAX_USER_ID || hasControlCharacters(value)) throw new InputError('That value is not valid.');
  return { kind: 'user', value };
}

export function parseIp(form: FormData, name = 'ip'): string {
  const ip = field(form, name).trim();
  if (ip.length === 0) throw new InputError('Write the address.');
  if (ip.length > 45 || !/^[0-9a-fA-F:.]+$/.test(ip) || !/[0-9a-fA-F:]/.test(ip)) throw new InputError('That does not look like an IP address.');
  return ip;
}

/** How long a manual block lasts, in seconds; empty means the policy's own duration. */
export function parseTtl(form: FormData): number | undefined {
  const raw = field(form, 'ttlHours').trim();
  if (raw === '') return undefined;
  if (!/^\d{1,5}$/.test(raw)) throw new InputError('The duration is a whole number of hours.');
  const seconds = Number(raw) * 3600;
  if (seconds < MIN_TTL || seconds > MAX_TTL) throw new InputError('A block lasts between 1 hour and 30 days (720 hours).');
  return seconds;
}

function whole(form: FormData, name: string, label: string): number {
  const raw = field(form, name).trim();
  if (!/^\d{1,9}$/.test(raw)) throw new InputError(`${label} must be a whole number.`);
  return Number(raw);
}

export const THRESHOLD_FIELDS: readonly (readonly [keyof Thresholds, string])[] = [
  ['blockBelow', 'Block below'],
  ['recoveryPoints', 'Recovery points'],
  ['recoveryIntervalSeconds', 'Recovery interval (s)'],
  ['ipBlockSessions', 'Blocked users to block an address (sessions if the share is off)'],
  ['ipBlockMinShare', 'Share of its users that must be blocked (%, 0 = off)'],
  ['ipBlockMaxAccounts', 'Blocked users that block it regardless (0 = no limit)'],
  ['ipBlockWindowSeconds', 'Window for the address rule (s)'],
  ['ipBlockSeconds', 'Address block duration (s)'],
  ['userBlockSessions', 'Blocked sessions to restrict a user (0 = off)'],
  ['userBlockWindowSeconds', 'Window for the user rule (s)'],
  ['userRestrictedScore', 'Highest score of a restricted user'],
  ['userRestrictedSeconds', 'User restriction duration (s)'],
  ['revocationBlockSeconds', 'Session block duration (s)'],
  ['scoreTtlSeconds', 'Score memory (s)'],
  ['dedupeTtlSeconds', 'Repeated-event memory (s)'],
  ['loginSprayAccounts', 'Failed accounts from one address to block it (0 = off)'],
  ['loginSprayWindowSeconds', 'Window for the sign-in rule (s)'],
  ['loginStuffingIps', 'Failed addresses on one account to report it (0 = off)'],
  ['loginStuffingWindowSeconds', 'Window for the account report (s)'],
];

export const RULE_FIELDS: readonly (readonly [keyof Omit<RuleSettings, 'enabled'>, string])[] = [
  ['points', 'Points'],
  ['threshold', 'Threshold'],
  ['windowSeconds', 'Window (s)'],
];

/**
 * The policy the form describes: every number is read from the form, everything else (the allowlist) is
 * kept from the policy the operator was editing. The engine checks ranges and answers with every problem.
 */
export function parsePolicyForm(form: FormData, base: Policy): PolicyContent {
  const rules = {} as Record<RuleName, RuleSettings>;
  for (const name of RULE_NAMES) {
    rules[name] = {
      enabled: field(form, `rules.${name}.enabled`) === 'on',
      points: whole(form, `rules.${name}.points`, `${name}: points`),
      threshold: whole(form, `rules.${name}.threshold`, `${name}: threshold`),
      windowSeconds: whole(form, `rules.${name}.windowSeconds`, `${name}: window`),
    };
  }
  const thresholds = {} as Record<keyof Thresholds, number>;
  for (const [key, label] of THRESHOLD_FIELDS) thresholds[key] = whole(form, `thresholds.${key}`, label);
  return { rules, thresholds, allowlist: { ips: [...base.allowlist.ips] } };
}

/** Two policies with the same settings: publishing it again would only add a version that changes nothing. */
export function samePolicy(a: PolicyContent, b: PolicyContent): boolean {
  const sorted = (_key: string, value: unknown): unknown =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : value;
  const key = (p: PolicyContent) => JSON.stringify({ rules: p.rules, thresholds: p.thresholds, allowlist: p.allowlist }, sorted);
  return key(a) === key(b);
}
