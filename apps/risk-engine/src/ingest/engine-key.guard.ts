import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { bearerKeyChecker } from '../core/auth/bearer-key.js';
import type { Env } from '../core/config/env.validation.js';

/** Authenticates the SDK with the shared engine key. The console has its own key and guard. */
@Injectable()
export class EngineKeyGuard implements CanActivate {
  private readonly matches: (authorization: unknown) => boolean;

  constructor(config: ConfigService<Env, true>) {
    this.matches = bearerKeyChecker(config.get('ENGINE_KEY', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.matches(context.switchToHttp().getRequest<Request>().headers.authorization)) throw new UnauthorizedException();
    return true;
  }
}
