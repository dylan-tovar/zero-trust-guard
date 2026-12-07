import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { bearerKeyChecker } from '../core/auth/bearer-key.js';
import type { Env } from '../core/config/env.validation.js';

/**
 * Authenticates the console with its own service key. It is not the SDK's key: an SDK that leaks its key
 * must not be able to unblock sessions or change policies. Without `CONSOLE_KEY` the internal API refuses everyone.
 */
@Injectable()
export class ConsoleKeyGuard implements CanActivate {
  private readonly matches: (authorization: unknown) => boolean;

  constructor(config: ConfigService<Env, true>) {
    this.matches = bearerKeyChecker(config.get('CONSOLE_KEY', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.matches(context.switchToHttp().getRequest<Request>().headers.authorization)) throw new UnauthorizedException();
    return true;
  }
}
