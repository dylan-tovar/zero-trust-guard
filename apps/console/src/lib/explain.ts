import type { Dictionary } from '@/i18n';
import type { Incident, RuleHit } from '@/server/engine/types';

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
