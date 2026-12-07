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

export interface RefreshTokenRecord {
  readonly id: string;
  readonly familyId: string;
  readonly userId: string;
  readonly jkt: string;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
  readonly revokedAt: Date | null;
}

interface RefreshTokenRow {
  id: string;
  family_id: string;
  user_id: string;
  jkt: string;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
}

/** Every method takes an executor so rotation can run all of its steps in one transaction. */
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

  /** Looks a token up without locking. Only good for learning which session it belongs to. */
  findByHash(tokenHash: string, executor: Queryable): Promise<RefreshTokenRecord | undefined> {
    return this.select(tokenHash, '', executor);
  }

  /** Locks the row, so two refreshes with the same token take turns instead of both succeeding. */
  findForUpdate(tokenHash: string, executor: Queryable): Promise<RefreshTokenRecord | undefined> {
    return this.select(tokenHash, ' FOR UPDATE', executor);
  }

  /**
   * One lock per session until the transaction ends. A row lock is not enough:
   * a reuse-triggered revocation must also see the token a concurrent rotation
   * inserts, and only a lock on the whole family orders them.
   */
  async lockFamily(familyId: string, executor: Queryable): Promise<void> {
    await executor.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [familyId]);
  }

  private async select(tokenHash: string, suffix: '' | ' FOR UPDATE', executor: Queryable): Promise<RefreshTokenRecord | undefined> {
    const { rows } = await executor.query<RefreshTokenRow>(
      `SELECT id, family_id, user_id, jkt, expires_at, used_at, revoked_at
         FROM demo.refresh_tokens WHERE token_hash = $1${suffix}`,
      [tokenHash],
    );
    const row = rows[0];
    return (
      row && {
        id: row.id,
        familyId: row.family_id,
        userId: row.user_id,
        jkt: row.jkt,
        expiresAt: row.expires_at,
        usedAt: row.used_at,
        revokedAt: row.revoked_at,
      }
    );
  }

  async markUsed(id: string, executor: Queryable): Promise<void> {
    await executor.query('UPDATE demo.refresh_tokens SET used_at = now() WHERE id = $1', [id]);
  }

  /** Ends the session: every token of the family stops working. */
  async revokeFamily(familyId: string, executor: Queryable): Promise<void> {
    await executor.query('UPDATE demo.refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [familyId]);
  }
}
