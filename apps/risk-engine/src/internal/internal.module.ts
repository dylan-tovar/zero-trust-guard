import { Module } from '@nestjs/common';
import { EngineModule } from '../engine/engine.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuditController, AuditVerification } from './audit.controller.js';
import { BlocksController } from './blocks.controller.js';
import { BlocksService } from './blocks.service.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { AllowlistController, PoliciesController } from './policies.controller.js';
import { PoliciesService } from './policies.service.js';
import { IncidentsController } from './incidents.controller.js';

/** The engine's administrative API (ENG-01). Its only intended client is the console, over the private network. */
@Module({
  imports: [EngineModule, AuditModule],
  controllers: [IncidentsController, BlocksController, PoliciesController, AllowlistController, AuditController],
  providers: [ConsoleKeyGuard, BlocksService, PoliciesService, AuditVerification],
})
export class InternalModule {}
