import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../core/config/env.validation.js';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Authenticates the SDK (and, later, the console) with the shared engine key.
 * Both sides are hashed first, so the comparison takes the same time whatever
 * the length or content of what the caller sent.
 */
@Injectable()
export class EngineKeyGuard implements CanActivate {
  private readonly expected: Buffer;

  constructor(config: ConfigService<Env, true>) {
    this.expected = digest(config.get('ENGINE_KEY', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().headers.authorization;
    const match = typeof header === 'string' ? /^Bearer (.+)$/.exec(header) : null;
    if (!match || !timingSafeEqual(digest(match[1]!), this.expected)) throw new UnauthorizedException();
    return true;
  }
}
