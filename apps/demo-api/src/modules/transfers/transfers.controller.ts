import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { MinTrustScore } from '@dylantovar/zero-trust-guard';
import { AccessTokenGuard } from '../auth/access-token.guard.js';
import { CurrentUser, type AuthContext } from '../auth/auth-context.js';
import { CreateTransferDto } from './dto/create-transfer.dto.js';
import type { Transfer } from './transfer.repository.js';
import { TransfersService } from './transfers.service.js';

// Sensitive: score 70 or more, and only from the caller's own accounts.
@Controller('transfers')
@UseGuards(AccessTokenGuard)
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @Post()
  @MinTrustScore(70)
  create(@Body() dto: CreateTransferDto, @CurrentUser() user: AuthContext): Promise<Transfer> {
    return this.transfers.transfer(user.userId, dto);
  }
}
