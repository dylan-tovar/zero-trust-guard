import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../../database/database.service.js';

export interface SessionRecord {
  readonly sid: string;
  readonly userId: string | null;
  readonly status: 'active' | 'revoked';
  readonly firstSeenAt: Date;
  readonly revokedAt: Date | null;
  readonly revokeReason: string | null;
}

interface SessionRow {
  sid: string;
  user_id: string | null;
  status: 'active' | 'revoked';
  first_seen_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
}

const toRecord = (r: SessionRow): SessionRecord => ({
  sid: r.sid,
  userId: r.user_id,
  status: r.status,
  firstSeenAt: r.first_seen_at,
  revokedAt: r.revoked_at,
  revokeReason: r.revoke_reason,
});

@Injectable()
export class SessionRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Records that the session exists. Safe to repeat. */
  async ensure(sid: string, q: Queryable = this.db): Promise<void> {
    await q.query('INSERT INTO engine.sessions (sid) VALUES ($1) ON CONFLICT (sid) DO NOTHING', [sid]);
  }

  /**
   * Marks the session revoked. Returns `true` only the first time: a session
   * already revoked keeps its original time and reason.
   */
  async revoke(sid: string, reason: string, at: Date, q: Queryable = this.db): Promise<boolean> {
    const { rowCount } = await q.query(
      `INSERT INTO engine.sessions (sid, status, revoked_at, revoke_reason) VALUES ($1, 'revoked', $2, $3)
       ON CONFLICT (sid) DO UPDATE SET status = 'revoked', revoked_at = EXCLUDED.revoked_at, revoke_reason = EXCLUDED.revoke_reason
       WHERE engine.sessions.status <> 'revoked'`,
      [sid, at, reason],
    );
    return rowCount === 1;
  }

  async find(sid: string, q: Queryable = this.db): Promise<SessionRecord | null> {
    const { rows } = await q.query<SessionRow>('SELECT * FROM engine.sessions WHERE sid = $1', [sid]);
    return rows[0] ? toRecord(rows[0]) : null;
  }
}
