import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../../database/database.service.js';
import { DEFAULT_POLICY, completeStoredRules, completeStoredThresholds, validatePolicyContent, type Policy, type PolicyContent } from '../../domain/policy.js';

interface PolicyRow {
  version: number;
  rules: unknown;
  thresholds: unknown;
  allowlist: unknown;
  author: string;
  reason: string | null;
  created_at: Date;
}

/** Arbitrary constant: two engines starting together create the first policy once. */
const POLICY_LOCK = 72_840_010;

function toPolicy(row: PolicyRow): Policy {
  const content = { rules: completeStoredRules(row.rules), thresholds: completeStoredThresholds(row.thresholds), allowlist: row.allowlist };
  // A row edited by hand must stop the engine, not silently score with garbage.
  const problems = validatePolicyContent(content);
  if (problems.length > 0) throw new Error(`policy v${row.version} is invalid: ${problems.join('; ')}`);
  return { ...(content as PolicyContent), version: row.version, author: row.author, reason: row.reason, createdAt: row.created_at };
}

@Injectable()
export class PolicyRepository {
  constructor(private readonly db: DatabaseService) {}

  /** The active policy: the highest version. Creates version 1 from the defaults on a fresh database. */
  async active(): Promise<Policy> {
    const found = await this.latest(this.db);
    if (found) return found;
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [POLICY_LOCK]);
      return (await this.latest(tx)) ?? this.insert(tx, DEFAULT_POLICY, 'system');
    });
  }

  /** Stores `content` as the next version. */
  async publish(content: PolicyContent, author: string, reason?: string): Promise<Policy> {
    const problems = validatePolicyContent(content);
    if (problems.length > 0) throw new Error(`invalid policy: ${problems.join('; ')}`);
    return this.insert(this.db, content, author, reason);
  }

  /**
   * Reads the active policy under a lock that lasts the transaction, so a change built from it cannot be
   * overtaken by another one: the next `insert` in `tx` is always version + 1 of what was read.
   */
  async lockActive(tx: Queryable): Promise<Policy> {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [POLICY_LOCK]);
    const found = await this.latest(tx);
    if (!found) throw new Error('no policy yet');
    return found;
  }

  /** Stores `content` as the next version inside `tx`. Call it after `lockActive`. */
  async publishIn(tx: Queryable, content: PolicyContent, author: string, reason: string): Promise<Policy> {
    const problems = validatePolicyContent(content);
    if (problems.length > 0) throw new Error(`invalid policy: ${problems.join('; ')}`);
    return this.insert(tx, content, author, reason);
  }

  /** Versions, newest first. The first one is the active policy. */
  async list(filter: { before?: number; limit: number }, q: Queryable = this.db): Promise<Policy[]> {
    const { rows } = await q.query<PolicyRow>(
      `SELECT * FROM engine.policies ${filter.before === undefined ? '' : 'WHERE version < $2'} ORDER BY version DESC LIMIT $1`,
      filter.before === undefined ? [filter.limit] : [filter.limit, filter.before],
    );
    return rows.map(toPolicy);
  }

  private async latest(q: Queryable): Promise<Policy | null> {
    const { rows } = await q.query<PolicyRow>('SELECT * FROM engine.policies ORDER BY version DESC LIMIT 1');
    return rows[0] ? toPolicy(rows[0]) : null;
  }

  private async insert(q: Queryable, content: PolicyContent, author: string, reason?: string): Promise<Policy> {
    const { rows } = await q.query<PolicyRow>(
      `INSERT INTO engine.policies (rules, thresholds, allowlist, author, reason)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [JSON.stringify(content.rules), JSON.stringify(content.thresholds), JSON.stringify(content.allowlist), author, reason ?? null],
    );
    return toPolicy(rows[0]!);
  }
}
