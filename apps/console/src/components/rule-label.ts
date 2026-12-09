import type { IncidentAction } from '@/server/engine/types';

export const ACTION_TONES: Record<IncidentAction, 'warn' | 'danger'> = { penalize: 'warn', block_session: 'danger', block_ip: 'danger', restrict_user: 'danger' };
