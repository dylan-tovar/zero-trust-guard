import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { ScoreStore } from '../adapters/redis/score-store.js';
import { PolicyProvider } from './policy-provider.js';

const TICK_MS = 5000;

/** Gives points back to sessions that have been quiet, gradually. A revoked session never gets any. */
@Injectable()
export class RecoveryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly scores: ScoreStore,
    private readonly policies: PolicyProvider,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  /** `nowMs` is a parameter so tests can move time forward instead of waiting. */
  async tick(nowMs = Date.now()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.scores.recoverDue(this.policies.current(), nowMs);
    } catch (error) {
      this.logger.warn({ message: 'recovery pass failed', error: (error as Error).message });
      return 0;
    } finally {
      this.running = false;
    }
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
