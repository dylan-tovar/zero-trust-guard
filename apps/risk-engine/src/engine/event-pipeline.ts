import { Inject, Injectable } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { GuardEvent } from '../domain/event.js';
import type { Policy } from '../domain/policy.js';
import { Keys } from '../redis/keys.js';
import { KEYS, REDIS } from '../redis/redis.module.js';
import { PolicyProvider } from './policy-provider.js';
import { StatsService } from './stats.service.js';

/** The step that turns a fresh event into score changes. */
export interface EventScorer {
  score(event: GuardEvent, policy: Policy): Promise<void>;
}
export const EVENT_SCORER = Symbol('EVENT_SCORER');

/** What happens to every accepted event: drop repeats, then score. */
@Injectable()
export class EventPipeline {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
    @Inject(EVENT_SCORER) private readonly scorer: EventScorer,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
    private readonly policies: PolicyProvider,
    private readonly stats: StatsService,
  ) {}

  async handle(event: GuardEvent): Promise<void> {
    const policy = this.policies.current();
    const seenKey = this.keys.seen(event.eventId);
    const fresh = await this.redis.set(seenKey, '1', 'EX', policy.thresholds.dedupeTtlSeconds, 'NX');
    if (fresh !== 'OK') {
      await this.stats.add('duplicates');
      return;
    }
    try {
      await this.scorer.score(event, policy);
    } catch (error) {
      // Forget the id so the same event can be processed if it is ever sent again.
      await this.redis.del(seenKey).catch(() => undefined);
      throw error;
    }
    await this.stats.add('processed');
  }

  /** Called by the queue when `handle` threw. Logs the event id only, never its content. */
  async failed(event: GuardEvent, error: unknown): Promise<void> {
    this.logger.error({ message: 'event processing failed', eventId: event.eventId, error: (error as Error).message });
    await this.stats.add('failed');
  }
}
