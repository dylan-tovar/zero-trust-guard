import { Module } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { BlockRepository } from '../adapters/postgres/block.repository.js';
import { IncidentRepository } from '../adapters/postgres/incident.repository.js';
import { PolicyRepository } from '../adapters/postgres/policy.repository.js';
import { SessionRepository } from '../adapters/postgres/session.repository.js';
import { RedisRuleSignals } from '../adapters/redis/rule-signals.js';
import { ScoreStore } from '../adapters/redis/score-store.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuditTrail } from '../audit/audit-trail.js';
import type { Env } from '../core/config/env.validation.js';
import { DatabaseService } from '../database/database.service.js';
import { WebhookNotifier } from '../webhook/webhook-notifier.js';
import { BLOCK_NOTIFIER, NoopBlockNotifier } from './block-notifier.js';
import { EnforcementService } from './enforcement.service.js';
import { EVENT_SCORER, EventPipeline } from './event-pipeline.js';
import { HeartbeatService } from './heartbeat.service.js';
import { PolicyProvider } from './policy-provider.js';
import { RecoveryService } from './recovery.service.js';
import { RuleScorer } from './rule-scorer.js';
import { StatsService } from './stats.service.js';

/** Everything that happens after an event is accepted: dedupe, rules, score, blocks, records. */
@Module({
  imports: [AuditModule],
  providers: [
    PolicyRepository,
    SessionRepository,
    IncidentRepository,
    BlockRepository,
    RedisRuleSignals,
    ScoreStore,
    PolicyProvider,
    StatsService,
    EnforcementService,
    RuleScorer,
    RecoveryService,
    HeartbeatService,
    EventPipeline,
    { provide: EVENT_SCORER, useExisting: RuleScorer },
    {
      provide: BLOCK_NOTIFIER,
      inject: [ConfigService, DatabaseService, AuditTrail, WINSTON_MODULE_NEST_PROVIDER],
      useFactory: (config: ConfigService<Env, true>, db: DatabaseService, audit: AuditTrail, logger: LoggerService) => {
        const url = config.get('WEBHOOK_URL', { infer: true });
        // Without a URL nobody is told; the blocks, incidents and audit records still happen.
        if (!url) return new NoopBlockNotifier();
        return new WebhookNotifier(
          {
            url,
            secret: config.get('WEBHOOK_SECRET', { infer: true })!,
            maxAttempts: config.get('WEBHOOK_MAX_ATTEMPTS', { infer: true }),
            timeoutMs: config.get('WEBHOOK_TIMEOUT_MS', { infer: true }),
            retryBaseMs: config.get('WEBHOOK_RETRY_BASE_MS', { infer: true }),
          },
          db,
          audit,
          logger,
        );
      },
    },
  ],
  exports: [EventPipeline, StatsService, PolicyProvider, IncidentRepository, BlockRepository, SessionRepository, ScoreStore, PolicyRepository],
})
export class EngineModule {}
