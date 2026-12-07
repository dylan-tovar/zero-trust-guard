import { Module } from '@nestjs/common';
import { EngineModule } from '../engine/engine.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { BlocksController } from './blocks.controller.js';
import { BlocksService } from './blocks.service.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { IncidentsController } from './incidents.controller.js';

/** The engine's administrative API (ENG-01). Its only intended client is the console, over the private network. */
@Module({
  imports: [EngineModule, AuditModule],
  controllers: [IncidentsController, BlocksController],
  providers: [ConsoleKeyGuard, BlocksService],
})
export class InternalModule {}
