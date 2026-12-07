import { Module } from '@nestjs/common';
import { PolicyRepository } from '../adapters/postgres/policy.repository.js';
import { EVENT_SCORER, EventPipeline } from '../engine/event-pipeline.js';
import { NoopScorer } from '../engine/noop-scorer.js';
import { PolicyProvider } from '../engine/policy-provider.js';
import { StatsService } from '../engine/stats.service.js';
import { EngineKeyGuard } from './engine-key.guard.js';
import { IngestController } from './ingest.controller.js';
import { IngestService } from './ingest.service.js';

@Module({
  controllers: [IngestController],
  providers: [
    PolicyRepository,
    PolicyProvider,
    StatsService,
    EventPipeline,
    IngestService,
    EngineKeyGuard,
    { provide: EVENT_SCORER, useClass: NoopScorer },
  ],
})
export class IngestModule {}
