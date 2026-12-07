import { Inject, Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { PolicyRepository } from '../adapters/postgres/policy.repository.js';
import type { Policy } from '../domain/policy.js';

const REFRESH_MS = 30_000;

/**
 * Keeps the active policy in memory so scoring never waits for PostgreSQL.
 * A change made through the console is picked up within `REFRESH_MS`; a failed
 * refresh keeps the last good policy rather than stopping the engine.
 */
@Injectable()
export class PolicyProvider implements OnModuleInit, OnApplicationShutdown {
  private policy?: Policy;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly repository: PolicyRepository,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  /** Fails the boot when there is no usable policy: scoring without rules would be silent. */
  async onModuleInit(): Promise<void> {
    this.policy = await this.repository.active();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref();
  }

  current(): Policy {
    if (!this.policy) throw new Error('policy not loaded');
    return this.policy;
  }

  async refresh(): Promise<void> {
    try {
      const next = await this.repository.active();
      if (next.version !== this.policy?.version) {
        this.logger.log({ message: 'policy changed', from: this.policy?.version, to: next.version });
      }
      this.policy = next;
    } catch (error) {
      this.logger.warn({ message: 'policy refresh failed, keeping the current one', error: (error as Error).message });
    }
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
