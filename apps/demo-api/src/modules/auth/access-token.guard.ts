import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jwtVerify } from 'jose';
import type { Env } from '../../core/config/env.validation.js';
import { BusinessException } from '../../core/exceptions/business.exception.js';
import { ACCESS_TOKEN_KEYS, type AccessTokenKeys } from './access-token-keys.js';
import type { AuthenticatedRequest } from './auth-context.js';

const invalidToken = () => new BusinessException(HttpStatus.UNAUTHORIZED, 'unauthorized', 'invalid_token');

/**
 * Tells the controller who is calling. It checks the token's signature,
 * issuer, audience and expiry on its own, whatever mode the SDK runs in:
 * ownership checks must never depend on another layer being switched on.
 * Proof of key possession (DPoP) is the SDK's job.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    @Inject(ACCESS_TOKEN_KEYS) private readonly keys: AccessTokenKeys,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^(?:DPoP|Bearer) (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw invalidToken();
    try {
      const { payload } = await jwtVerify(token, this.keys.publicKey, {
        algorithms: ['ES256'],
        issuer: this.config.get('ACCESS_TOKEN_ISSUER', { infer: true }),
        audience: this.config.get('ACCESS_TOKEN_AUDIENCE', { infer: true }),
      });
      if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw invalidToken();
      request.auth = { userId: payload.sub, sessionId: payload.sid };
      return true;
    } catch {
      throw invalidToken();
    }
  }
}
