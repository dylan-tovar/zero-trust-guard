import { HttpStatus, Injectable } from '@nestjs/common';
import { BusinessException } from '../../core/exceptions/business.exception.js';
import { DatabaseService } from '../../database/database.service.js';
import { AccountRepository } from './account.repository.js';
import type { CreateTransferDto } from './dto/create-transfer.dto.js';
import { TransferRepository, type Transfer } from './transfer.repository.js';

@Injectable()
export class TransfersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly accounts: AccountRepository,
    private readonly transfers: TransferRepository,
  ) {}

  /**
   * Moves money between two accounts in one transaction. Both rows are locked
   * before anything is read, so the balance checked is the balance debited.
   */
  transfer(userId: string, dto: CreateTransferDto): Promise<Transfer> {
    if (dto.fromAccountId === dto.toAccountId) {
      throw new BusinessException(HttpStatus.BAD_REQUEST, 'bad_request', 'same_account');
    }
    return this.db.transaction(async (tx) => {
      const locked = await this.accounts.lockForTransfer([dto.fromAccountId, dto.toAccountId], tx);
      // "Not yours" and "does not exist" look the same: the API never confirms an account id.
      const source = locked.find((a) => a.id === dto.fromAccountId && a.userId === userId);
      if (!source) throw new BusinessException(HttpStatus.NOT_FOUND, 'not_found', 'account_not_found');
      if (!locked.some((a) => a.id === dto.toAccountId)) {
        throw new BusinessException(HttpStatus.NOT_FOUND, 'not_found', 'destination_not_found');
      }
      if (source.balanceCents < dto.amountCents) {
        throw new BusinessException(HttpStatus.UNPROCESSABLE_ENTITY, 'unprocessable', 'insufficient_funds');
      }
      await this.accounts.adjustBalance(dto.fromAccountId, -dto.amountCents, tx);
      await this.accounts.adjustBalance(dto.toAccountId, dto.amountCents, tx);
      return this.transfers.create(
        { userId, fromAccountId: dto.fromAccountId, toAccountId: dto.toAccountId, amountCents: dto.amountCents },
        tx,
      );
    });
  }
}
