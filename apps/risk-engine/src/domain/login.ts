import type { GuardEvent } from './event.js';
import type { Policy } from './policy.js';
import { CLIENT_GAVE_UP, type RuleSignals } from './rules.js';

/** One address trying many accounts: the signature of password spraying. */
export interface LoginSpray {
  readonly rule: 'loginSpray';
  readonly ip: string;
  /** How many different accounts failed from the address within the window. */
  readonly accounts: number;
}

/** Many addresses trying one account: the signature of credential stuffing. */
export interface LoginStuffing {
  readonly rule: 'loginStuffing';
  /** Opaque hash of the account, as the SDK sent it. */
  readonly account: string;
  /** How many different addresses failed on the account within the window. */
  readonly ips: number;
}

export type LoginFinding = LoginSpray | LoginStuffing;

/** Statuses that say nothing about the credentials: a client that gave up (a timeout, or nginx's 499) and a rate limit. */
const NOT_A_REFUSAL: ReadonlySet<number> = new Set([...CLIENT_GAVE_UP, 429]);

/**
 * A sign-in the application refused. A refusal the SDK made itself (it sets a reason, such as `blocked`) and the
 * statuses above do not count: when the backend stalls, every client behind one address gives up, and none of
 * them was refused.
 */
const isFailedAttempt = (e: GuardEvent): boolean =>
  e.login === true && e.status >= 400 && e.status < 500 && !NOT_A_REFUSAL.has(e.status) && e.reason === undefined;

/** The key a finding's once-per-window claim was taken under: the address, or the account. */
const claimedBy = (found: LoginFinding): string => (found.rule === 'loginSpray' ? `ip:${found.ip}` : `acct:${found.account}`);

/** Gives back the claim of a finding whose consequence could not be recorded, so the next attempt can raise it again. */
export const releaseLogin = (found: LoginFinding, signals: RuleSignals): Promise<void> => signals.release(found.rule, claimedBy(found));

/**
 * Looks at one sign-in attempt, which has no session and so no score to lower. Returns what this attempt tips over
 * its threshold: an address that tried too many accounts, and an account that too many addresses tried. Each fires
 * once per window. Nothing here blocks an account, which would let an attacker lock their victims out.
 */
export async function evaluateLogin(event: GuardEvent, policy: Policy, signals: RuleSignals): Promise<LoginFinding[]> {
  if (!isFailedAttempt(event) || event.ip === undefined || event.account === undefined) return [];
  const { loginSprayAccounts, loginSprayWindowSeconds, loginStuffingIps, loginStuffingWindowSeconds } = policy.thresholds;
  const found: LoginFinding[] = [];

  if (loginSprayAccounts > 0) {
    // The prefixes keep an address and an account from sharing a key with a session id or with each other.
    const accounts = await signals.distinct('loginSpray', `ip:${event.ip}`, event.account, loginSprayWindowSeconds);
    if (accounts >= loginSprayAccounts && (await signals.claim('loginSpray', `ip:${event.ip}`, loginSprayWindowSeconds))) {
      found.push({ rule: 'loginSpray', ip: event.ip, accounts });
    }
  }
  if (loginStuffingIps > 0) {
    const ips = await signals.distinct('loginStuffing', `acct:${event.account}`, event.ip, loginStuffingWindowSeconds);
    if (ips >= loginStuffingIps && (await signals.claim('loginStuffing', `acct:${event.account}`, loginStuffingWindowSeconds))) {
      found.push({ rule: 'loginStuffing', account: event.account, ips });
    }
  }
  return found;
}
