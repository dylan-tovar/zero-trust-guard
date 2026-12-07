import { Module } from '@nestjs/common';
import { EngineModule } from '../engine/engine.module.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { IncidentsController } from './incidents.controller.js';

/** The engine's administrative API (ENG-01). Its only intended client is the console, over the private network. */
@Module({
  imports: [EngineModule],
  controllers: [IncidentsController],
  providers: [ConsoleKeyGuard],
})
export class InternalModule {}
