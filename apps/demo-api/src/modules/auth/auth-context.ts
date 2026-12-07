import { createParamDecorator, HttpStatus, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { BusinessException } from '../../core/exceptions/business.exception.js';

/** Who is calling, taken from an access token whose signature was verified. */
export interface AuthContext {
  readonly userId: string;
  readonly sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

/** Injects the verified caller. Controllers never read the request or the token themselves. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext): AuthContext => {
  const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  // Only reachable if a route forgot AccessTokenGuard: fail closed.
  if (!auth) throw new BusinessException(HttpStatus.UNAUTHORIZED, 'unauthorized', 'invalid_token');
  return auth;
});
