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

export function pointsLabel(points: number, t: Dictionary): string {
  return points > 0 ? t.incidents.minusPoints(points) : t.incidents.noPoints;
}

/** The engine's own reasons for a block, in words; anything else was typed by a person. */
export function blockReason(reason: string, t: Dictionary): string | undefined {
  if (reason === 'score_below_threshold') return t.blocks.lowScore;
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
