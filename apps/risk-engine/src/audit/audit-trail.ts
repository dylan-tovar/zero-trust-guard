import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../database/database.service.js';
import type { AuditRecord } from '../domain/audit-chain.js';
import { AuditLogRepository, type NewAuditEntry } from './audit-log.repository.js';

export const ACTOR = 'engine';

/** What the rest of the engine uses to write to the audit log. */
@Injectable()
export class AuditTrail {
  constructor(
    private readonly db: DatabaseService,
    private readonly log: AuditLogRepository,
  ) {}

  /** Adds a record inside `tx`, the transaction that makes the change being recorded. */
  record(tx: Queryable, entry: NewAuditEntry, now = new Date()): Promise<AuditRecord> {
    return this.log.append(tx, entry, now);
  }

  /** The chain starts with a startup record. Safe to call every boot: it writes only on an empty log. */
  async ensureGenesis(content: Record<string, unknown>): Promise<void> {
    await this.db.transaction((tx) => this.log.appendIfEmpty(tx, { actor: ACTOR, action: 'genesis', content }, new Date()));
  }
}
