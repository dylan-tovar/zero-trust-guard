import { Inject, Injectable } from '@nestjs/common';
import { ChainVerifier, type ChainReport } from '../domain/audit-chain.js';
import { AUDIT_ANCHOR, type AuditAnchor } from './audit-anchor.js';
import { AuditLogRepository } from './audit-log.repository.js';

@Injectable()
export class AuditVerifier {
  constructor(
    private readonly log: AuditLogRepository,
    @Inject(AUDIT_ANCHOR) private readonly anchor: AuditAnchor,
  ) {}

  /** Recomputes every hash and compares the chain with the copies kept outside PostgreSQL. */
  async verify(): Promise<ChainReport> {
    const verifier = new ChainVerifier(await this.anchor.entries());
    for await (const record of this.log.scan()) verifier.push(record);
    return verifier.finish();
  }
}
