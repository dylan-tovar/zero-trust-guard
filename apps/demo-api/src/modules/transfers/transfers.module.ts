import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AccountRepository } from './account.repository.js';
import { TransferRepository } from './transfer.repository.js';
import { TransfersController } from './transfers.controller.js';
import { TransfersService } from './transfers.service.js';

@Module({
  imports: [AuthModule],
  controllers: [TransfersController],
  providers: [TransfersService, AccountRepository, TransferRepository],
})
export class TransfersModule {}
