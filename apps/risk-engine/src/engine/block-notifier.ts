import { Injectable } from '@nestjs/common';
import type { RuleHit } from '../adapters/postgres/incident.repository.js';

/** What an operator is told when the engine blocks something. */
export interface BlockAlert {
  readonly incidentId: number;
  readonly action: 'block_session' | 'block_ip';
  readonly sid?: string;
  readonly ip?: string;
  readonly score: number;
  /** The rules that took points, with when and why. */
  readonly rules: readonly RuleHit[];
  readonly policyVersion: number;
  /** ISO time. */
  readonly at: string;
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
