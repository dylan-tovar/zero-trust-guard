import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { BlockRepository } from '../adapters/postgres/block.repository.js';
import { IncidentRepository, type RuleHit } from '../adapters/postgres/incident.repository.js';
import { SessionRepository } from '../adapters/postgres/session.repository.js';
import { DEFAULT_POLICY } from '../domain/policy.js';
import { AuditTrail } from '../audit/audit-trail.js';
import { DatabaseService } from '../database/database.service.js';
import { Keys } from '../redis/keys.js';
import { KEYS, REDIS } from '../redis/redis.module.js';
import { BLOCK_NOTIFIER, type BlockNotifier } from './block-notifier.js';

export const REVOKE_REASON = 'score_below_threshold';

/** A pending block written before blocks carried an expiry (or with a damaged one) lasts the default revocation. */
function expiryOf(b: BlockRecord): Date {
  const given = b.expiresAt ? new Date(b.expiresAt) : undefined;
  if (given && !Number.isNaN(given.getTime())) return given;
  return new Date(new Date(b.at).getTime() + DEFAULT_POLICY.thresholds.revocationBlockSeconds * 1000);
}
const RECONCILE_MS = 30_000;

export interface PenaltyRecord {
  readonly sid: string;
  readonly ip?: string;
  readonly score: number;
  readonly hits: readonly RuleHit[];
  readonly policyVersion: number;
}

/** A session block that Redis already enforces and PostgreSQL must now remember. */
export interface BlockRecord extends PenaltyRecord {
  /** ISO time of the block. */
  readonly at: string;
  /** ISO time when Redis lets the block go. */
  readonly expiresAt?: string;
}

export interface IpBlockRecord {
  readonly ip: string;
  /** The session whose block tipped the address over. Absent when the address was blocked for its sign-in attempts. */
  readonly sid?: string;
  /** Why the address was blocked; defaults to the share of blocked sessions behind it. */
  readonly reason?: string;
  /** What the rule saw, kept in the audit record. */
  readonly detail?: Readonly<Record<string, unknown>>;
  readonly score: number;
  readonly policyVersion: number;
  /** ISO time when Redis lets the block go. */
  readonly expiresAt: string;
}

/** An account that many different addresses failed to sign in as. Nothing is blocked: it is only reported. */
export interface LoginStuffingRecord {
  /** Opaque hash of the account, as the SDK sent it. */
  readonly account: string;
  readonly ips: number;
  readonly windowSeconds: number;
  readonly policyVersion: number;
}

export interface UserRestrictionRecord {
  readonly sub: string;
  /** The blocked session that tipped the account over. */
  readonly sid: string;
  readonly ip?: string;
  /** The highest score the account's sessions can now have. */
  readonly score: number;
  readonly policyVersion: number;
  /** ISO time when Redis lets the restriction go. */
  readonly expiresAt: string;
}

/**
 * Writes to PostgreSQL what the engine already did in Redis: sessions,
 * incidents and audit records, in one transaction each. Redis acts first, so
 * the block protects the API without waiting for the database; a block that
 * could not be recorded is kept in a pending list and retried until it is.
 */
@Injectable()
export class EnforcementService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private reconciling = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: SessionRepository,
    private readonly incidents: IncidentRepository,
    private readonly blocks: BlockRepository,
    private readonly audit: AuditTrail,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(KEYS) private readonly keys: Keys,
    @Inject(BLOCK_NOTIFIER) private readonly notifier: BlockNotifier,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.reconcile();
    this.timer = setInterval(() => void this.reconcile(), RECONCILE_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** A penalty that did not reach the threshold. */
  async penalized(p: PenaltyRecord): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.sessions.ensure(p.sid, tx);
      const incident = await this.incidents.insert(
        { sid: p.sid, ...(p.ip && { ip: p.ip }), score: p.score, rules: p.hits, action: 'penalize', policyVersion: p.policyVersion },
        tx,
      );
      await this.audit.record(tx, {
        actor: 'engine',
        action: 'penalize',
        content: { incidentId: incident.id, sid: p.sid, ip: p.ip, score: p.score, rules: p.hits, policyVersion: p.policyVersion },
      });
    });
  }

  /** The session fell below the threshold and Redis already blocks it. Never throws: a failure is retried. */
  async blocked(b: BlockRecord): Promise<void> {
    // Written before the database, so a crash right here still leaves a trace to finish later.
    await this.redis.hset(this.keys.pendingBlocks, b.sid, JSON.stringify(b)).catch(() => undefined);
    await this.persistBlock(b);
  }

  /**
   * Credential stuffing leaves a record in the tamper-evident audit log and nothing else. It has no session,
   * address or user an incident could hang on, and acting on the account would let an attacker lock its owner out.
   * Returns whether the record was written, so the caller can give the report another chance.
   */
  async loginStuffing(r: LoginStuffingRecord): Promise<boolean> {
    try {
      await this.db.transaction((tx) =>
        this.audit.record(tx, {
          actor: 'engine',
          action: 'login_stuffing',
          content: { account: r.account, addresses: r.ips, windowSeconds: r.windowSeconds, policyVersion: r.policyVersion },
        }),
      );
      this.logger.warn({ message: 'credential stuffing suspected', account: r.account, addresses: r.ips });
      return true;
    } catch (error) {
      this.logger.error({ message: 'could not record credential stuffing', account: r.account, error: (error as Error).message });
      return false;
    }
  }

  /** Records an address block that Redis already enforces. Never throws; returns whether the record was written. */
  async ipBlocked(b: IpBlockRecord): Promise<boolean> {
    try {
      const at = new Date();
      const incident = await this.db.transaction(async (tx) => {
        const row = await this.incidents.insert(
          { ...(b.sid !== undefined && { sid: b.sid }), ip: b.ip, score: b.score, rules: [], action: 'block_ip', policyVersion: b.policyVersion },
          tx,
        );
        await this.audit.record(tx, {
          actor: 'engine',
          action: 'block_ip',
          content: { incidentId: row.id, ip: b.ip, ...(b.sid !== undefined && { triggeredBy: b.sid }), ...(b.reason !== undefined && { reason: b.reason }), ...(b.detail !== undefined && { detail: b.detail }), policyVersion: b.policyVersion },
        });
        await this.blocks.insert(
          { kind: 'ip', value: b.ip, source: 'engine', reason: b.reason ?? 'blocked_sessions_from_one_address', incidentId: row.id, expiresAt: new Date(b.expiresAt) },
          tx,
        );
        return row;
      });
      await this.notifier.notify({
        incidentId: incident.id,
        action: 'block_ip',
        ...(b.sid !== undefined && { sid: b.sid }),
        ip: b.ip,
        score: b.score,
        rules: [],
        policyVersion: b.policyVersion,
        at: at.toISOString(),
      });
      return true;
    } catch (error) {
      this.logger.error({ message: 'could not record an ip block', ip: b.ip, error: (error as Error).message });
      return false;
    }
  }

  async userRestricted(r: UserRestrictionRecord): Promise<void> {
    try {
      const at = new Date();
      const where = { sid: r.sid, ...(r.ip && { ip: r.ip }) };
      const incident = await this.db.transaction(async (tx) => {
        const row = await this.incidents.insert(
          { ...where, userId: r.sub, score: r.score, rules: [], action: 'restrict_user', policyVersion: r.policyVersion },
          tx,
        );
        await this.audit.record(tx, {
          actor: 'engine',
          action: 'restrict_user',
          content: { incidentId: row.id, sub: r.sub, triggeredBy: r.sid, score: r.score, expiresAt: r.expiresAt, policyVersion: r.policyVersion },
        });
        await this.blocks.insert(
          { kind: 'user', value: r.sub, source: 'engine', reason: 'blocked_sessions_of_one_user', incidentId: row.id, expiresAt: new Date(r.expiresAt) },
          tx,
        );
        return row;
      });
      await this.notifier.notify({
        incidentId: incident.id,
        action: 'restrict_user',
        ...where,
        sub: r.sub,
        score: r.score,
        rules: [],
        policyVersion: r.policyVersion,
        at: at.toISOString(),
        expiresAt: r.expiresAt,
      });
    } catch (error) {
      this.logger.error({ message: 'could not record an account restriction', sid: r.sid, error: (error as Error).message });
    }
  }

  /** Records every block that is still pending. Safe to repeat and to run from several engines. */
  async reconcile(): Promise<number> {
    if (this.reconciling) return 0;
    this.reconciling = true;
    try {
      const pending = await this.redis.hgetall(this.keys.pendingBlocks).catch(() => ({}) as Record<string, string>);
      let done = 0;
      for (const raw of Object.values(pending)) {
        try {
          await this.persistBlock(JSON.parse(raw) as BlockRecord);
          done += 1;
        } catch (error) {
          this.logger.error({ message: 'pending block could not be read', error: (error as Error).message });
        }
      }
      return done;
    } finally {
      this.reconciling = false;
    }
  }

  private async persistBlock(b: BlockRecord): Promise<void> {
    try {
      const incident = await this.db.transaction(async (tx) => {
        // Already revoked means an earlier attempt committed: nothing to write twice.
        if (!(await this.sessions.revoke(b.sid, REVOKE_REASON, new Date(b.at), tx))) return null;
        const row = await this.incidents.insert(
          { sid: b.sid, ...(b.ip && { ip: b.ip }), score: b.score, rules: b.hits, action: 'block_session', policyVersion: b.policyVersion },
          tx,
        );
        await this.audit.record(tx, {
          actor: 'engine',
          action: 'block_session',
          content: { incidentId: row.id, sid: b.sid, ip: b.ip, score: b.score, rules: b.hits, policyVersion: b.policyVersion, blockedAt: b.at },
        });
        await this.blocks.insert(
          { kind: 'session', value: b.sid, source: 'engine', reason: REVOKE_REASON, incidentId: row.id, expiresAt: expiryOf(b) },
          tx,
        );
        return row;
      });
      await this.redis.hdel(this.keys.pendingBlocks, b.sid).catch(() => undefined);
      if (incident) {
        await this.notifier.notify({
          incidentId: incident.id,
          action: 'block_session',
          sid: b.sid,
          ...(b.ip && { ip: b.ip }),
          score: b.score,
          rules: b.hits,
          policyVersion: b.policyVersion,
          at: b.at,
        });
      }
    } catch (error) {
      // Left in the pending list: the next reconcile tries again.
      this.logger.error({ message: 'block not recorded yet, will retry', sid: b.sid, error: (error as Error).message });
    }
  }
}
