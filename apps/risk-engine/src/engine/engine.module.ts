import { Module } from '@nestjs/common';
import { IncidentRepository } from '../adapters/postgres/incident.repository.js';
import { PolicyRepository } from '../adapters/postgres/policy.repository.js';
import { SessionRepository } from '../adapters/postgres/session.repository.js';
import { RedisRuleSignals } from '../adapters/redis/rule-signals.js';
import { ScoreStore } from '../adapters/redis/score-store.js';
import { AuditModule } from '../audit/audit.module.js';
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
    { provide: BLOCK_NOTIFIER, useClass: NoopBlockNotifier },
  ],
  exports: [EventPipeline, StatsService, PolicyProvider],
})
export class EngineModule {}
