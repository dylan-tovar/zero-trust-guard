import { SetMetadata } from '@nestjs/common';
import type { ZeroTrustRequest } from '../config/options';

export const PUBLIC_KEY = 'zero-trust:public';
export const MIN_TRUST_SCORE_KEY = 'zero-trust:min-trust-score';
export const LOGIN_KEY = 'zero-trust:login';

/** Marks a route as public: no credentials needed, but IP rate limits and blocks still apply. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);

/** Minimum trust score (0-100) a session needs on this route. Any value above 0 marks it sensitive. */
export const MinTrustScore = (score: number): MethodDecorator & ClassDecorator => {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError('MinTrustScore expects a number between 0 and 100');
  }
  return SetMetadata(MIN_TRUST_SCORE_KEY, score);
};

/** The request as the login extractor sees it: the SDK's slice plus the parsed body, when the app parses one. */
export type LoginRequest = ZeroTrustRequest & { readonly body?: unknown };

export interface LoginRouteOptions {
  /**
   * Returns who is trying to sign in (an email or a username), or `undefined` when the request carries none.
   * The SDK reports only a short hash of it, never the value, so the risk engine can tell accounts apart.
   */
  readonly account?: (req: LoginRequest) => string | undefined;
}

/**
 * Marks the route that checks credentials. It needs no token, like `@Public()`, and the SDK reports each attempt
 * so the risk engine can spot one address trying many accounts, or many addresses trying one account.
 * The risk engine counts an attempt as failed when the application answers with a 4xx, except a timeout (408), a rate
 * limit (429) and a client that left before the answer (499); the SDK does not need to know why.
 */
export const LoginRoute = (options: LoginRouteOptions = {}): MethodDecorator & ClassDecorator => SetMetadata(LOGIN_KEY, options);
