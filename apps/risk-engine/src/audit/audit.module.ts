import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../core/config/env.validation.js';
import { AUDIT_ANCHOR, FileAuditAnchor } from './audit-anchor.js';
import { AuditAnchorService } from './audit-anchor.service.js';
import { AuditLogRepository } from './audit-log.repository.js';
import { AuditTrail } from './audit-trail.js';
import { AuditVerifier } from './audit-verifier.js';

@Module({
  providers: [
    AuditLogRepository,
    AuditTrail,
    AuditVerifier,
    AuditAnchorService,
    {
      provide: AUDIT_ANCHOR,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => new FileAuditAnchor(config.get('AUDIT_ANCHOR_FILE', { infer: true })),
    },
  ],
  exports: [AuditTrail, AuditVerifier, AuditLogRepository],
})
export class AuditModule {}
