import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../../database/database.service.js';

export interface NewRefreshToken {
  readonly familyId: string;
  readonly userId: string;
  readonly tokenHash: string;
  readonly jkt: string;
  readonly expiresAt: Date;
}

@Injectable()
export class RefreshTokenRepository {
  constructor(private readonly db: DatabaseService) {}

  async create(token: NewRefreshToken, executor: Queryable = this.db): Promise<void> {
    await executor.query(
      `INSERT INTO demo.refresh_tokens (id, family_id, user_id, token_hash, jkt, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), token.familyId, token.userId, token.tokenHash, token.jkt, token.expiresAt],
    );
  }
}
