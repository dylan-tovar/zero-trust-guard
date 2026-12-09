import { Injectable } from '@nestjs/common';
import type { RuleHit } from '../adapters/postgres/incident.repository.js';

/** What an operator is told when the engine blocks something or restricts an account. */
export interface BlockAlert {
  readonly incidentId: number;
  readonly action: 'block_session' | 'block_ip' | 'restrict_user';
  readonly sid?: string;
  /** The restricted user. */
  readonly sub?: string;
  readonly ip?: string;
  readonly score: number;
  /** The rules that took points, with when and why. */
  readonly rules: readonly RuleHit[];
  readonly policyVersion: number;
  /** ISO time. */
  readonly at: string;
  /** When a restriction ends on its own. */
  readonly expiresAt?: string;
}

/** Tells someone a block happened. Implementations must not throw: the block already stands. */
export interface BlockNotifier {
  notify(alert: BlockAlert): Promise<void>;
}
export const BLOCK_NOTIFIER = Symbol('BLOCK_NOTIFIER');

@Injectable()
export class NoopBlockNotifier implements BlockNotifier {
  async notify(): Promise<void> {}
}
