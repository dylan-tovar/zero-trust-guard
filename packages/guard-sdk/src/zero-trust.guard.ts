import { CanActivate, ExecutionContext, Inject, Injectable, Logger } from '@nestjs/common';
import { ZERO_TRUST_OPTIONS, type ResolvedOptions } from './config/options';

/**
 * Work in progress (PRD 1, v0.1): still a pass-through until the validation
 * pipeline is wired in. It never rejects.
 */
@Injectable()
export class ZeroTrustGuard implements CanActivate {
  private readonly logger = new Logger(ZeroTrustGuard.name);

  constructor(@Inject(ZERO_TRUST_OPTIONS) private readonly options: ResolvedOptions) {}

  canActivate(_context: ExecutionContext): boolean {
    this.logger.debug(`request allowed (mode=${this.options.mode})`);
    return true;
  }
}
