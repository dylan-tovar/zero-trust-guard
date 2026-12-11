export type AuditTone = 'danger' | 'warn' | 'ok' | 'neutral';

/** The colour of an audit record's action: what shuts something out is red, what lets it back in is amber. */
export function auditTone(action: string): AuditTone {
  if (action.startsWith('unblock') || action.startsWith('lift')) return 'warn';
  if (action.startsWith('block')) return 'danger';
  if (action === 'audit_verify') return 'ok';
  return 'neutral';
}
