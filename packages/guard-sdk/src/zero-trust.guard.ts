import { CanActivate, ExecutionContext, Inject, Injectable, Logger } from '@nestjs/common';
import { ZERO_TRUST_OPTIONS, type ZeroTrustOptions } from './zero-trust.options';

/**
 * Phase 0: a pass-through guard. It never rejects; security logic arrives in v0.1.
 */
@Injectable()
export class ZeroTrustGuard implements CanActivate {
  private readonly logger = new Logger(ZeroTrustGuard.name);

  constructor(@Inject(ZERO_TRUST_OPTIONS) private readonly options: ZeroTrustOptions) {}

  canActivate(_context: ExecutionContext): boolean {
    this.logger.debug(`request allowed (mode=${this.options.mode ?? 'observe'})`);
    return true;
  }
}
