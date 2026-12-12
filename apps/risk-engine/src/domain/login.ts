import type { GuardEvent } from './event.js';
import type { Policy } from './policy.js';
import type { RuleSignals } from './rules.js';

/** One address trying many accounts: the signature of password spraying. */
export interface LoginSpray {
  readonly rule: 'loginSpray';
  readonly ip: string;
  /** How many different accounts failed from the address within the window. */
  readonly accounts: number;
}

/**
 * A sign-in the application refused. A rate limit (429) and a refusal the SDK made itself (it sets a reason, such
 * as `blocked`) say nothing about the credentials, so they do not count.
 */
const isFailedAttempt = (e: GuardEvent): boolean =>
  e.login === true && e.status >= 400 && e.status < 500 && e.status !== 429 && e.reason === undefined;

/**
 * Looks at one sign-in attempt, which has no session and so no score to lower. Returns the spray when this attempt
 * is the one that tips an address over the threshold. It fires once per window, and never blocks an account: that
 * would let an attacker lock their victims out.
 */
export async function evaluateLogin(event: GuardEvent, policy: Policy, signals: RuleSignals): Promise<LoginSpray | null> {
  const { loginSprayAccounts: threshold, loginSprayWindowSeconds: windowSeconds } = policy.thresholds;
  if (threshold === 0 || !isFailedAttempt(event) || event.ip === undefined || event.account === undefined) return null;
  // The prefix keeps an address from sharing a key with a session id.
  const who = `ip:${event.ip}`;
  const accounts = await signals.distinct('loginSpray', who, event.account, windowSeconds);
  if (accounts < threshold) return null;
  return (await signals.claim('loginSpray', who, windowSeconds)) ? { rule: 'loginSpray', ip: event.ip, accounts } : null;
}
