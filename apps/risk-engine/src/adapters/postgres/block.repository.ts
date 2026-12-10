import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../../database/database.service.js';

/** `user` is an account restriction: not refused outright, but listed and lifted like a block. */
export type BlockKind = 'session' | 'ip' | 'user';
export type BlockSource = 'engine' | 'manual';

export interface NewBlock {
  readonly kind: BlockKind;
  readonly value: string;
  readonly source: BlockSource;
  readonly reason: string;
  readonly operator?: string;
  readonly incidentId?: number;
  readonly expiresAt: Date;
}

export interface Block {
  readonly id: number;
  readonly kind: BlockKind;
  readonly value: string;
  readonly source: BlockSource;
  readonly reason: string;
  readonly operator: string | null;
  readonly incidentId: number | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly releasedAt: Date | null;
  readonly releasedBy: string | null;
  readonly releaseReason: string | null;
}

interface BlockRow {
  id: string;
  kind: BlockKind;
  value: string;
  source: BlockSource;
  reason: string;
  operator: string | null;
  incident_id: string | null;
  created_at: Date;
  expires_at: Date;
  released_at: Date | null;
  released_by: string | null;
  release_reason: string | null;
}

const toBlock = (r: BlockRow): Block => ({
  id: Number(r.id),
  kind: r.kind,
  value: r.value,
  source: r.source,
  reason: r.reason,
  operator: r.operator,
  incidentId: r.incident_id === null ? null : Number(r.incident_id),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  releasedAt: r.released_at,
  releasedBy: r.released_by,
  releaseReason: r.release_reason,
});

@Injectable()
export class BlockRepository {
  constructor(private readonly db: DatabaseService) {}

  async insert(block: NewBlock, q: Queryable = this.db): Promise<Block> {
    const { rows } = await q.query<BlockRow>(
      `INSERT INTO engine.blocks (kind, value, source, reason, operator, incident_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [block.kind, block.value, block.source, block.reason, block.operator ?? null, block.incidentId ?? null, block.expiresAt],
    );
    return toBlock(rows[0]!);
  }

  /** Blocks nobody lifted and that have not expired, newest first. Pass the last id of a page as `before`. */
  async listActive(filter: { kind?: BlockKind; before?: number; limit: number }, q: Queryable = this.db): Promise<Block[]> {
    const params: unknown[] = [];
    const where = ['released_at IS NULL', 'expires_at > now()'];
    if (filter.kind !== undefined) {
      params.push(filter.kind);
      where.push(`kind = $${params.length}`);
    }
    if (filter.before !== undefined) {
      params.push(filter.before);
      where.push(`id < $${params.length}`);
    }
    params.push(filter.limit);
    const { rows } = await q.query<BlockRow>(
      `SELECT * FROM engine.blocks WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map(toBlock);
  }

  /** The block still in force for a session or address, if any. */
  async findActive(kind: BlockKind, value: string, q: Queryable = this.db): Promise<Block | null> {
    const { rows } = await q.query<BlockRow>(
      `SELECT * FROM engine.blocks WHERE kind = $1 AND value = $2 AND released_at IS NULL AND expires_at > now()
       ORDER BY id DESC LIMIT 1`,
      [kind, value],
    );
    return rows[0] ? toBlock(rows[0]) : null;
  }

  /** Marks every block in force for the target as lifted. Returns how many rows changed. */
  async release(kind: BlockKind, value: string, by: string, reason: string, at: Date, q: Queryable = this.db): Promise<number> {
    const { rowCount } = await q.query(
      `UPDATE engine.blocks SET released_at = $4, released_by = $3, release_reason = $5
       WHERE kind = $1 AND value = $2 AND released_at IS NULL`,
      [kind, value, by, at, reason],
    );
    return rowCount ?? 0;
  }
}
