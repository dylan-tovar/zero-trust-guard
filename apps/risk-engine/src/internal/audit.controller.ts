import { Body, ConflictException, Controller, Get, Header, HttpCode, HttpStatus, Injectable, Post, Query, UseGuards } from '@nestjs/common';
import { AuditLogRepository } from '../audit/audit-log.repository.js';
import { AuditTrail } from '../audit/audit-trail.js';
import { AuditVerifier } from '../audit/audit-verifier.js';
import { DatabaseService } from '../database/database.service.js';
import type { AuditRecord, ChainReport } from '../domain/audit-chain.js';
import { ConsoleKeyGuard } from './console-key.guard.js';
import { optionalInt, optionalText } from './query.js';
import { parseWriteIntent } from './write-intent.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/** Verifies the chain on request. Reading every record is expensive, so only one verification runs at a time. */
@Injectable()
export class AuditVerification {
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly verifier: AuditVerifier,
    private readonly trail: AuditTrail,
  ) {}

  async run(operator: string, reason: string): Promise<ChainReport> {
    if (this.running) throw new ConflictException('a verification is already running');
    this.running = true;
    try {
      const report = await this.verifier.verify();
      // The check itself is an action somebody took, whatever it found: it joins the chain after the fact.
      await this.db.transaction((tx) =>
        this.trail.record(tx, {
          actor: `operator:${operator}`,
          action: 'audit_verified',
          content: { operator, reason, ok: report.ok, records: report.records, anchors: report.anchors, failures: report.failures },
        }),
      );
      return report;
    } finally {
      this.running = false;
    }
  }
}

@Controller('internal/audit')
@UseGuards(ConsoleKeyGuard)
export class AuditController {
  constructor(
    private readonly log: AuditLogRepository,
    private readonly verification: AuditVerification,
  ) {}

  /** Records newest first. Filters: action, actor. Pagination: `limit` and `before` (a `seq`). */
  @Get()
  @Header('cache-control', 'no-store')
  async list(@Query() query: Record<string, unknown>): Promise<{ items: AuditRecord[]; nextBefore?: number }> {
    const limit = optionalInt(query, 'limit', 1, MAX_LIMIT) ?? DEFAULT_LIMIT;
    const action = optionalText(query, 'action', 64);
    const actor = optionalText(query, 'actor', 80);
    const before = optionalInt(query, 'before', 1, Number.MAX_SAFE_INTEGER);
    const rows = await this.log.page({
      ...(action !== undefined && { action }),
      ...(actor !== undefined && { actor }),
      ...(before !== undefined && { before }),
      limit: limit + 1,
    });
    const items = rows.slice(0, limit);
    return rows.length > limit ? { items, nextBefore: items[items.length - 1]!.seq } : { items };
  }

  /**
   * Recomputes every hash and compares the chain with the copies kept outside PostgreSQL. Answers 200 with
   * `ok: false` and the failures when the chain does not hold: the check ran, and that is its result.
   */
  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @Header('cache-control', 'no-store')
  verify(@Body() body: unknown): Promise<ChainReport> {
    const { operator, reason } = parseWriteIntent(body);
    return this.verification.run(operator, reason);
  }
}
