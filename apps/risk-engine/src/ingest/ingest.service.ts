import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Env } from '../core/config/env.validation.js';
import type { GuardEvent } from '../domain/event.js';
import { EventPipeline } from '../engine/event-pipeline.js';
import { StatsService } from '../engine/stats.service.js';
import { parseBatch, type BatchError } from './ndjson.js';
import { ShardedQueue } from './sharded-queue.js';

export interface IngestResult {
  /** Non-blank lines in the batch. */
  readonly received: number;
  /** Valid events handed to the scorer. */
  readonly accepted: number;
  readonly invalid: number;
  /** The first few problems, by line number; values are never echoed. */
  readonly errors: readonly BatchError[];
}

/** Returned when the queue has no room: nothing from the batch was taken. */
export class OverloadedError extends Error {
  constructor(readonly dropped: number) {
    super('engine overloaded');
  }
}

const SHARDS = 8;
const MAX_ERRORS_RETURNED = 5;

@Injectable()
export class IngestService implements OnApplicationShutdown {
  private readonly queue: ShardedQueue<GuardEvent>;

  constructor(
    config: ConfigService<Env, true>,
    pipeline: EventPipeline,
    private readonly stats: StatsService,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {
    this.queue = new ShardedQueue<GuardEvent>({
      shards: SHARDS,
      capacity: config.get('INGEST_QUEUE_SIZE', { infer: true }),
      // One session's events stay in order; an event without a session is keyed by its source.
      keyOf: (e) => e.sid ?? e.ip ?? e.eventId,
      handle: (e) => pipeline.handle(e),
      onError: (e, error) => void pipeline.failed(e, error),
    });
  }

  /** Validates the batch and queues it. Scoring happens later, off the request. */
  async ingest(body: string): Promise<IngestResult> {
    const { events, invalid } = parseBatch(body);
    const received = events.length + invalid.length;
    await this.stats.add('received', received);
    await this.stats.add('invalid', invalid.length);
    if (!this.queue.offer(events)) {
      await this.stats.add('dropped', events.length);
      this.logger.warn({ message: 'ingest queue full, batch rejected', events: events.length, queued: this.queue.size });
      throw new OverloadedError(events.length);
    }
    return { received, accepted: events.length, invalid: invalid.length, errors: invalid.slice(0, MAX_ERRORS_RETURNED) };
  }

  /** Waits for queued events before the process exits, so a restart does not discard them. */
  async onApplicationShutdown(): Promise<void> {
    const left = await this.queue.close(5000);
    if (left > 0) {
      await this.stats.add('dropped', left);
      this.logger.warn({ message: 'shutdown left events unprocessed', left });
    }
  }
}
