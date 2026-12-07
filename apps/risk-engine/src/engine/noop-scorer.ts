import { Injectable } from '@nestjs/common';
import type { EventScorer } from './event-pipeline.js';

/** Placeholder until the rules are wired in. */
@Injectable()
export class NoopScorer implements EventScorer {
  async score(): Promise<void> {}
}
