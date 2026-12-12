import { createHash } from 'node:crypto';
import type { GuardEvent } from './event.js';
import type { Policy, RuleName, SignalName } from './policy.js';

/**
 * What the rules need to remember between events. The domain asks questions in
 * terms of signals; Redis (or a fake in tests) answers them.
 */
export interface RuleSignals {
  /** Counts one occurrence in a fixed window that starts at the first one. Returns the count. */
  count(rule: SignalName, sid: string, windowSeconds: number): Promise<number>;
  /** Adds `member` to the distinct ones seen in the last `windowSeconds`. Returns how many there are. */
  distinct(rule: SignalName, sid: string, member: string, windowSeconds: number): Promise<number>;
  /** Extends the run of consecutive errors, or ends it. Returns the run's length. */
  streak(sid: string, isError: boolean, windowSeconds: number): Promise<number>;
  /**
   * Compares the event's IP and agent with what the session used before and
   * remembers the new ones. The first sighting is a baseline, not a change.
   */
  networkChanged(sid: string, ip: string | undefined, userAgent: string | undefined, ttlSeconds: number): Promise<boolean>;
  /** `true` once per window: the rule may take points now, and is in cooldown afterwards. */
  claim(rule: SignalName, sid: string, windowSeconds: number): Promise<boolean>;
  /** Gives back a claim whose consequence could not be recorded, so the rule may fire again within the window. */
  release(rule: SignalName, sid: string): Promise<void>;
}

/** A rule that took points from a session, and why. */
export interface Firing {
  readonly rule: RuleName;
  readonly points: number;
  /** ISO time, on the engine's clock. */
  readonly at: string;
  readonly detail: Readonly<Record<string, unknown>>;
}

/**
 * Statuses that say the client gave up, not that it was refused: a timeout, and nginx's 499 for a client that left
 * before the answer. A stalled backend produces them for everyone, so no rule may hold them against a session.
 */
export const CLIENT_GAVE_UP: ReadonlySet<number> = new Set([408, 499]);

const isClientError = (status: number) => status >= 400 && status < 500 && !CLIENT_GAVE_UP.has(status);
const isSuccess = (status: number) => status >= 200 && status < 300;
const isRefusedResource = (status: number) => status === 403 || status === 404;

/**
 * Refused resources a session needs of its own before the account-wide count can hurt it. A session of the same
 * user that merely ran into one dead link while someone else was at work, the owner's perhaps, is left alone.
 */
const MIN_SESSION_SHARE = 3;
/** Under which id a session's share is counted. Releasing the session has to forget it. */
export const sessionShareId = (sid: string): string => `sid:${sid}`;

/** A route template can be long: the signal key carries a short hash of it, and the record the template itself, cut. */
const routeKey = (route: string): string => createHash('sha256').update(route).digest('hex').slice(0, 16);
const MAX_ROUTE_DETAIL = 256;

/**
 * Applies every enabled rule to one event of an authenticated session and
 * returns the rules that fire. Each rule fires at most once per session and
 * window, so a single burst costs its points once, not once per request.
 */
export async function evaluateRules(event: GuardEvent, sid: string, policy: Policy, signals: RuleSignals, now: Date): Promise<Firing[]> {
  const { rules } = policy;
  const fired: Firing[] = [];
  // What the request asked for: the path, or its hash with the query when `/orders?id=1` and `/orders?id=2` differ only there.
  const resourceId = event.resource ?? event.path;
  const fire = async (rule: RuleName, detail: Record<string, unknown>): Promise<void> => {
    const settings = rules[rule];
    if (await signals.claim(rule, sid, settings.windowSeconds)) {
      fired.push({ rule, points: settings.points, at: now.toISOString(), detail: { eventId: event.eventId, eventTs: event.ts, ...detail } });
    }
  };

  // A proof reused: the SDK says so with the `replay` reason.
  if (rules.replay.enabled && event.reason === 'replay') {
    const seen = await signals.count('replay', sid, rules.replay.windowSeconds);
    if (seen >= rules.replay.threshold) await fire('replay', { seen });
  }

  // Many different resources refused: someone is walking identifiers.
  if (rules.enumeration.enabled && isRefusedResource(event.status)) {
    const distinct = await signals.distinct('enumeration', sid, resourceId, rules.enumeration.windowSeconds);
    if (distinct >= rules.enumeration.threshold) await fire('enumeration', { distinctResources: distinct });
  }

  // The application itself refuses the session on several sensitive resources: probing for privileges. A refusal
  // the SDK made (a low score, a replay) has a reason and is not counted, or the session would pay for it twice.
  if (rules.privilegeProbing.enabled && event.sensitive === true && event.status === 403 && event.reason === undefined) {
    const distinct = await signals.distinct('privilegeProbing', sid, resourceId, rules.privilegeProbing.windowSeconds);
    if (distinct >= rules.privilegeProbing.threshold) await fire('privilegeProbing', { distinctResources: distinct });
  }

  // Many different resources read under one route template: someone is walking identifiers, and getting answers.
  // The set is kept per session and route, so releasing a session does not delete it: it expires within the window.
  if (rules.resourceWalk.enabled && event.route !== undefined && isSuccess(event.status)) {
    const { threshold, windowSeconds } = rules.resourceWalk;
    const distinct = await signals.distinct('resourceWalk', `${sid}|${routeKey(event.route)}`, resourceId, windowSeconds);
    if (distinct >= threshold) await fire('resourceWalk', { distinctResources: distinct, route: event.route.slice(0, MAX_ROUTE_DETAIL) });
  }

  // The same walk spread over several sessions of one user, each too small to count on its own.
  if (rules.accountEnumeration.enabled && event.sub !== undefined && isRefusedResource(event.status)) {
    const { threshold, windowSeconds } = rules.accountEnumeration;
    // The prefixes keep a user id from sharing a key with a session id.
    const distinctResources = await signals.distinct('accountEnumeration', `sub:${event.sub}`, resourceId, windowSeconds);
    const sessionResources = await signals.distinct('accountEnumeration', sessionShareId(sid), resourceId, windowSeconds);
    if (distinctResources >= threshold && sessionResources >= MIN_SESSION_SHARE) {
      await fire('accountEnumeration', { distinctResources, sessionResources });
    }
  }

  // A run of client errors with no success in between. Server errors and a client that gave up are not the session's doing.
  if (rules.repeatedFailures.enabled && (isClientError(event.status) || event.status < 400)) {
    const run = await signals.streak(sid, isClientError(event.status), rules.repeatedFailures.windowSeconds);
    if (run >= rules.repeatedFailures.threshold) await fire('repeatedFailures', { consecutiveErrors: run });
  }

  // Keeps hitting the SDK's rate limit: one 429 can be a burst of clicks, many are not.
  if (rules.rateAbuse.enabled && event.reason === 'rate_limited') {
    const limited = await signals.count('rateAbuse', sid, rules.rateAbuse.windowSeconds);
    if (limited >= rules.rateAbuse.threshold) await fire('rateAbuse', { limited });
  }

  // The same session suddenly coming from somewhere else.
  if (rules.networkChange.enabled && (event.ip !== undefined || event.userAgent !== undefined)) {
    const changed = await signals.networkChanged(sid, event.ip, event.userAgent, policy.thresholds.scoreTtlSeconds);
    if (changed) {
      const changes = await signals.count('networkChange', sid, rules.networkChange.windowSeconds);
      if (changes >= rules.networkChange.threshold) await fire('networkChange', { changes });
    }
  }

  return fired;
}
