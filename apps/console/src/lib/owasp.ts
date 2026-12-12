import { latestHits } from '@/lib/explain';
import type { Incident, RuleName } from '@/server/engine/types';

/** The two categories of the OWASP Top 10 (2025) this tool addresses. */
export type OwaspCategory = 'A01' | 'A07';

/**
 * Which category a rule speaks to. `null` is a decision, not a gap: a run of errors or a flood is not
 * an access-control or authentication failure by itself, and tagging it would overstate what the tool sees.
 * Typed over every rule, so a new rule cannot ship without being placed here.
 */
export const OWASP_BY_RULE: Record<RuleName, OwaspCategory | null> = {
  replay: 'A07',
  networkChange: 'A07',
  enumeration: 'A01',
  accountEnumeration: 'A01',
  resourceWalk: 'A01',
  privilegeProbing: 'A01',
  repeatedFailures: null,
  rateAbuse: null,
};

/** The categories of what just happened in an incident, sorted and without repeats. */
export function owaspOfIncident(incident: Incident): OwaspCategory[] {
  const found = new Set<OwaspCategory>();
  for (const { rule } of latestHits(incident.rules)) {
    const category = OWASP_BY_RULE[rule];
    if (category) found.add(category);
  }
  return [...found].sort();
}

/** The engine's own reasons for a block that belong to a category. A reason typed by a person never does. */
export function owaspOfBlockReason(reason: string): OwaspCategory | undefined {
  return reason === 'login_spraying' ? 'A07' : undefined;
}
