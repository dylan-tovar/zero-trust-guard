import { isIP } from 'node:net';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BlockRepository, type Block, type BlockKind } from '../adapters/postgres/block.repository.js';
import { SessionRepository } from '../adapters/postgres/session.repository.js';
import { ScoreStore } from '../adapters/redis/score-store.js';
import { AuditTrail } from '../audit/audit-trail.js';
import { DatabaseService } from '../database/database.service.js';
import { ID, SUBJECT } from '../domain/event.js';
import { PolicyProvider } from '../engine/policy-provider.js';
import type { WriteIntent } from './write-intent.js';

export const MANUAL_BLOCK_REASON = 'manual_block';
export const MIN_TTL_SECONDS = 60;
export const MAX_TTL_SECONDS = 30 * 24 * 3600;

/** Normalizes the target of a block: a session id, an IP address in the form the SDK looks it up, or a user id. */
export function parseTarget(kind: string, value: string): { kind: BlockKind; value: string } {
  if (kind === 'session') {
    if (!ID.test(value)) throw new BadRequestException('not a valid session id');
    return { kind, value };
  }
  if (kind === 'ip') {
    if (isIP(value) === 0) throw new BadRequestException('not a valid IP address');
    return { kind, value };
  }
  if (kind === 'user') {
    if (!SUBJECT.test(value)) throw new BadRequestException('not a valid user id');
    return { kind, value };
  }
  throw new BadRequestException('kind must be session, ip or user');
}

const actorOf = (intent: WriteIntent): string => `operator:${intent.operator}`;

/**
 * What an operator does to blocks. Redis acts first, because it is what the SDK enforces; PostgreSQL then records
 * the change and its audit entry in one transaction. A call that failed after Redis can be repeated.
 */
@Injectable()
export class BlocksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly blocks: BlockRepository,
    private readonly sessions: SessionRepository,
    private readonly scores: ScoreStore,
    private readonly audit: AuditTrail,
    private readonly policies: PolicyProvider,
  ) {}

  list(filter: { kind?: BlockKind; before?: number; limit: number }): Promise<Block[]> {
    return this.blocks.listActive(filter);
  }

  async block(target: { kind: BlockKind; value: string }, intent: WriteIntent, ttlSeconds?: number): Promise<Block> {
    // Only the engine restricts accounts; an operator can lift a restriction, not create one.
    if (target.kind === 'user') throw new BadRequestException('kind must be session or ip');
    const policy = this.policies.current();
    // A trusted address is observed but never punished, by hand either.
    if (target.kind === 'ip' && policy.allowlist.ips.includes(target.value)) {
      throw new ConflictException('the address is in the allowlist; remove it first');
    }
    if (await this.blocks.findActive(target.kind, target.value)) throw new ConflictException('already blocked');

    const ttl = ttlSeconds ?? (target.kind === 'session' ? policy.thresholds.revocationBlockSeconds : policy.thresholds.ipBlockSeconds);
    const now = new Date();
    if (target.kind === 'session') await this.scores.blockSession(target.value, ttl);
    else await this.scores.blockIp(target.value, ttl);

    return this.db.transaction(async (tx) => {
      // Two operators blocking the same target at once: the second waits here, then sees the first one's row.
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`block:${target.kind}:${target.value}`]);
      if (await this.blocks.findActive(target.kind, target.value, tx)) throw new ConflictException('already blocked');
      if (target.kind === 'session') await this.sessions.revoke(target.value, MANUAL_BLOCK_REASON, now, tx);
      const block = await this.blocks.insert(
        { ...target, source: 'manual', reason: intent.reason, operator: intent.operator, expiresAt: new Date(now.getTime() + ttl * 1000) },
        tx,
      );
      await this.audit.record(tx, {
        actor: actorOf(intent),
        action: 'manual_block',
        content: { ...target, reason: intent.reason, operator: intent.operator, ttlSeconds: ttl, blockId: block.id },
      });
      return block;
    });
  }

  /**
   * Lifts a block. For a session this also releases the revocation (the history stays), so its next request is
   * not refused for being blocked and it starts again from 100. For a user it lifts the restriction and forgets
   * the blocked sessions counted so far.
   */
  async release(target: { kind: BlockKind; value: string }, intent: WriteIntent): Promise<{ released: true }> {
    const release = {
      session: (value: string) => this.scores.releaseSession(value),
      ip: (value: string) => this.scores.releaseIp(value),
      user: (value: string) => this.scores.releaseUser(value),
    };
    const refusing = await release[target.kind](target.value);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const lifted = await this.blocks.release(target.kind, target.value, intent.operator, intent.reason, now, tx);
      const revoked = target.kind === 'session' && (await this.sessions.release(target.value, intent.operator, intent.reason, now, tx));
      if (!refusing && lifted === 0 && !revoked) throw new NotFoundException('nothing to unblock');
      await this.audit.record(tx, {
        actor: actorOf(intent),
        action: 'unblock',
        content: { ...target, reason: intent.reason, operator: intent.operator, blocksLifted: lifted, sessionReleased: revoked, wasRefusedBySdk: refusing },
      });
    });
    return { released: true };
  }
}
