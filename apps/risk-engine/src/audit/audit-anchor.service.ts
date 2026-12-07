import { Inject, Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Env } from '../core/config/env.validation.js';
import { AUDIT_ANCHOR, type AuditAnchor } from './audit-anchor.js';
import { AuditLogRepository } from './audit-log.repository.js';
import { AuditTrail } from './audit-trail.js';

/** Copies the chain's latest hash outside PostgreSQL, now and every few seconds, whenever it has moved. */
@Injectable()
export class AuditAnchorService implements OnModuleInit, OnApplicationShutdown {
  private lastPublishedSeq = 0;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly log: AuditLogRepository,
    private readonly trail: AuditTrail,
    private readonly config: ConfigService<Env, true>,
    @Inject(AUDIT_ANCHOR) private readonly anchor: AuditAnchor,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.trail.ensureGenesis({ message: 'risk engine audit chain started' });
    // Resume where the file left off, so a restart does not copy the same hash again.
    const known = await this.anchor.entries();
    this.lastPublishedSeq = known.at(-1)?.seq ?? 0;
    await this.publishIfChanged();
    this.timer = setInterval(() => void this.publishIfChanged(), this.config.get('AUDIT_ANCHOR_INTERVAL_SECONDS', { infer: true }) * 1000);
    this.timer.unref();
  }

  /** Returns `true` when a new copy was made. A failure is logged and retried on the next beat. */
  async publishIfChanged(): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      const latest = await this.log.latest();
      if (!latest || latest.seq <= this.lastPublishedSeq) return false;
      await this.anchor.publish({ seq: latest.seq, hash: latest.hash, at: new Date().toISOString() });
      this.lastPublishedSeq = latest.seq;
      return true;
    } catch (error) {
      this.logger.error({ message: 'audit anchor failed', error: (error as Error).message });
      return false;
    } finally {
      this.running = false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.publishIfChanged();
  }
}
