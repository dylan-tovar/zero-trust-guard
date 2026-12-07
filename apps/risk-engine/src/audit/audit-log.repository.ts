import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../database/database.service.js';
import { computeHash, GENESIS_PREV_HASH, normalizeContent, type AuditRecord } from '../domain/audit-chain.js';

/** Arbitrary constant: every writer of the chain queues on it, so records are written one by one, in order. */
const AUDIT_LOCK = 72_840_020;

interface AuditRow {
  seq: string;
  ts: Date;
  actor: string;
  action: string;
  content: unknown;
  prev_hash: string;
  hash: string;
}

const toRecord = (r: AuditRow): AuditRecord => ({
  seq: Number(r.seq),
  ts: r.ts.toISOString(),
  actor: r.actor,
  action: r.action,
  content: r.content,
  prevHash: r.prev_hash,
  hash: r.hash,
});

export interface NewAuditEntry {
  readonly actor: string;
  readonly action: string;
  readonly content: unknown;
}

@Injectable()
export class AuditLogRepository {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Adds one record at the end of the chain. Call it inside the transaction
   * that makes the change being audited: the lock is held until that
   * transaction ends, so keep it short. The record exists if and only if the change does.
   */
  async append(tx: Queryable, entry: NewAuditEntry, now: Date): Promise<AuditRecord> {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_LOCK]);
    return this.appendLocked(tx, entry, now);
  }

  /** Writes the first record, but only if the chain is still empty. Two engines starting together write one. */
  async appendIfEmpty(tx: Queryable, entry: NewAuditEntry, now: Date): Promise<AuditRecord | null> {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [AUDIT_LOCK]);
    return (await this.latest(tx)) ? null : this.appendLocked(tx, entry, now);
  }

  private async appendLocked(tx: Queryable, entry: NewAuditEntry, now: Date): Promise<AuditRecord> {
    const last = await this.latest(tx);
    const body = {
      seq: (last?.seq ?? 0) + 1,
      ts: now.toISOString(),
      actor: entry.actor,
      action: entry.action,
      content: normalizeContent(entry.content),
    };
    const prevHash = last?.hash ?? GENESIS_PREV_HASH;
    const hash = computeHash(prevHash, body);
    await tx.query(
      `INSERT INTO engine.audit_log (seq, ts, actor, action, content, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [body.seq, body.ts, body.actor, body.action, JSON.stringify(body.content), prevHash, hash],
    );
    return { ...body, prevHash, hash };
  }

  /** Records newest first. Pass the last `seq` of a page as `before` to get the next one. */
  async page(filter: { action?: string; actor?: string; before?: number; limit: number }, q: Queryable = this.db): Promise<AuditRecord[]> {
    const params: unknown[] = [];
    const where: string[] = [];
    const add = (clause: string, value: unknown) => {
      params.push(value);
      where.push(clause.replace('?', `$${params.length}`));
    };
    if (filter.action !== undefined) add('action = ?', filter.action);
    if (filter.actor !== undefined) add('actor = ?', filter.actor);
    if (filter.before !== undefined) add('seq < ?', filter.before);
    params.push(filter.limit);
    const { rows } = await q.query<AuditRow>(
      `SELECT * FROM engine.audit_log ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map(toRecord);
  }

  async latest(q: Queryable = this.db): Promise<AuditRecord | null> {
    const { rows } = await q.query<AuditRow>('SELECT * FROM engine.audit_log ORDER BY seq DESC LIMIT 1');
    return rows[0] ? toRecord(rows[0]) : null;
  }

  /** Reads the chain in order, a page at a time, so verifying a long chain does not load it whole. */
  async *scan(pageSize = 500): AsyncGenerator<AuditRecord> {
    let after = 0;
    for (;;) {
      const { rows } = await this.db.query<AuditRow>('SELECT * FROM engine.audit_log WHERE seq > $1 ORDER BY seq LIMIT $2', [after, pageSize]);
      for (const row of rows) yield toRecord(row);
      if (rows.length < pageSize) return;
      after = Number(rows.at(-1)!.seq);
    }
  }
}
