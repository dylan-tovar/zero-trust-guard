import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../../database/database.service.js';
import type { RuleName } from '../../domain/policy.js';

/** One rule that took points, and when. */
export interface RuleHit {
  readonly rule: RuleName;
  readonly points: number;
  /** ISO time. */
  readonly at: string;
  readonly detail?: Record<string, unknown>;
}

export type IncidentAction = 'penalize' | 'block_session' | 'block_ip' | 'restrict_user';

export interface NewIncident {
  readonly sid?: string;
  readonly ip?: string;
  /** The user an account restriction applies to. */
  readonly userId?: string;
  readonly score: number;
  readonly rules: readonly RuleHit[];
  readonly action: IncidentAction;
  readonly policyVersion: number;
}

export interface Incident extends NewIncident {
  readonly id: number;
  readonly createdAt: Date;
}

interface IncidentRow {
  id: string;
  sid: string | null;
  ip: string | null;
  user_id: string | null;
  score: number;
  rules: RuleHit[];
  action: IncidentAction;
  policy_version: number;
  created_at: Date;
}

const toIncident = (r: IncidentRow): Incident => ({
  id: Number(r.id),
  ...(r.sid !== null && { sid: r.sid }),
  ...(r.ip !== null && { ip: r.ip }),
  ...(r.user_id !== null && { userId: r.user_id }),
  score: r.score,
  rules: r.rules,
  action: r.action,
  policyVersion: r.policy_version,
  createdAt: r.created_at,
});

export interface IncidentFilter {
  readonly sid?: string;
  readonly ip?: string;
  readonly action?: IncidentAction;
  readonly from?: Date;
  readonly to?: Date;
  /** Keyset cursor: only incidents older than this id. */
  readonly before?: number;
  readonly limit: number;
}

@Injectable()
export class IncidentRepository {
  constructor(private readonly db: DatabaseService) {}

  async insert(incident: NewIncident, q: Queryable = this.db): Promise<Incident> {
    const { rows } = await q.query<IncidentRow>(
      `INSERT INTO engine.incidents (sid, ip, user_id, score, rules, action, policy_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        incident.sid ?? null,
        incident.ip ?? null,
        incident.userId ?? null,
        incident.score,
        JSON.stringify(incident.rules),
        incident.action,
        incident.policyVersion,
      ],
    );
    return toIncident(rows[0]!);
  }

  /** Every rule hit that took points from the session so far, oldest first, capped to the latest `limit`. */
  async hitsFor(sid: string, limit = 50, q: Queryable = this.db): Promise<RuleHit[]> {
    const { rows } = await q.query<{ rules: RuleHit[] }>(
      `SELECT rules FROM engine.incidents WHERE sid = $1 AND action = 'penalize' ORDER BY id`,
      [sid],
    );
    return rows.flatMap((r) => r.rules).slice(-limit);
  }

  async forSession(sid: string, q: Queryable = this.db): Promise<Incident[]> {
    const { rows } = await q.query<IncidentRow>('SELECT * FROM engine.incidents WHERE sid = $1 ORDER BY id', [sid]);
    return rows.map(toIncident);
  }

  /** Newest first. Pass the last id of a page as `before` to get the next one. */
  async list(filter: IncidentFilter, q: Queryable = this.db): Promise<Incident[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (clause: string, value: unknown) => {
      params.push(value);
      where.push(clause.replace('?', `$${params.length}`));
    };
    if (filter.sid !== undefined) add('sid = ?', filter.sid);
    if (filter.ip !== undefined) add('ip = ?', filter.ip);
    if (filter.action !== undefined) add('action = ?', filter.action);
    if (filter.from !== undefined) add('created_at >= ?', filter.from);
    if (filter.to !== undefined) add('created_at <= ?', filter.to);
    if (filter.before !== undefined) add('id < ?', filter.before);
    params.push(filter.limit);
    const { rows } = await q.query<IncidentRow>(
      `SELECT * FROM engine.incidents ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map(toIncident);
  }

  async find(id: number, q: Queryable = this.db): Promise<Incident | undefined> {
    const { rows } = await q.query<IncidentRow>('SELECT * FROM engine.incidents WHERE id = $1', [id]);
    return rows[0] ? toIncident(rows[0]) : undefined;
  }
}
