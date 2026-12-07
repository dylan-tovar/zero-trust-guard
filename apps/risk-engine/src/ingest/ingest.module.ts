import { Module } from '@nestjs/common';
import { EngineModule } from '../engine/engine.module.js';
import { EngineKeyGuard } from './engine-key.guard.js';
import { IngestController } from './ingest.controller.js';
import { IngestService } from './ingest.service.js';

@Module({
  imports: [EngineModule],
  controllers: [IngestController],
  providers: [IngestService, EngineKeyGuard],
})
export class IngestModule {}
