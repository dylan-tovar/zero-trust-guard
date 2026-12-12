import type { Dictionary } from '@/i18n';
import type { BlockKind, Incident, RuleHit } from '@/server/engine/types';

/**
 * An incident carries the whole history of its session. What just happened are the hits sharing the
 * newest timestamp.
 */
export function latestHits(rules: readonly RuleHit[]): RuleHit[] {
  const newest = rules.reduce((max, hit) => (hit.at > max ? hit.at : max), '');
  return rules.filter((hit) => hit.at === newest);
}

export function headline(incident: Incident, t: Dictionary): string {
  if (incident.action === 'block_ip') return t.stories.ipBlock;
  if (incident.action === 'restrict_user') return t.stories.userRestriction;
  const [hit] = latestHits(incident.rules);
  return (hit && t.stories[hit.rule]?.happened) ?? t.stories.other;
}

/** A short title and the plain-words story under it: the rule that just fired, or the outcome for address and user incidents. */
export function incidentTitle(incident: Incident, t: Dictionary): { title: string; detail: string } {
  const detail = headline(incident, t);
  if (incident.action === 'block_ip' || incident.action === 'restrict_user') return { title: t.actions[incident.action], detail };
  const [hit] = latestHits(incident.rules);
  return { title: (hit && t.rules[hit.rule]) ?? t.actions[incident.action], detail };
}

/** Trust starts at 100: how much a session has lost, and how long its hits span (zero when there is one or none). */
export function sessionJourney(incident: Incident): { lost: number; spanSeconds: number } {
  const times = incident.rules.map((hit) => new Date(hit.at).getTime()).filter((n) => !Number.isNaN(n));
  const spanSeconds = times.length > 1 ? Math.round((Math.max(...times) - Math.min(...times)) / 1000) : 0;
  return { lost: Math.max(0, 100 - incident.score), spanSeconds };
}

export function pointsLabel(points: number, t: Dictionary): string {
  return points > 0 ? t.incidents.minusPoints(points) : t.incidents.noPoints;
}

/** The engine's own reasons for a block, in words; anything else was typed by a person. */
export function blockReason(reason: string, t: Dictionary): string | undefined {
  if (reason === 'score_below_threshold') return t.blocks.lowScore;
  if (reason === 'login_spraying') return t.blocks.loginSpraying;
  if (reason === 'blocked_sessions_from_one_address') return t.blocks.manySessions;
  if (reason === 'blocked_sessions_of_one_user') return t.blocks.repeatOffender;
  return undefined;
}

/** What to call a block of each kind and its unblock button. */
export function unblockText(kind: BlockKind, t: Dictionary) {
  return {
    session: { badge: t.common.session, trigger: t.blocks.unblockSession, confirm: t.blocks.unblock, summary: t.blocks.sessionSummary },
    ip: { badge: t.common.address, trigger: t.blocks.unblockAddress, confirm: t.blocks.unblock, summary: t.blocks.addressSummary },
    user: { badge: t.blocks.restrictedUser, trigger: t.blocks.liftRestriction, confirm: t.blocks.lift, summary: t.blocks.userSummary },
  }[kind];
}
