import type { IncidentAction, RuleName } from '@/server/engine/types';

export const RULE_LABELS: Record<RuleName, string> = {
  replay: 'Replayed proof',
  enumeration: 'Enumeration',
  repeatedFailures: 'Repeated failures',
  networkChange: 'Network change',
  rateAbuse: 'Rate-limit abuse',
};

export const ACTION_LABELS: Record<IncidentAction, string> = {
  penalize: 'Penalized',
  block_session: 'Session blocked',
  block_ip: 'Address blocked',
};

export const ACTION_TONES: Record<IncidentAction, 'warn' | 'danger'> = { penalize: 'warn', block_session: 'danger', block_ip: 'danger' };
