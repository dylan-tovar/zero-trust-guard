import { SetMetadata } from '@nestjs/common';

export const PUBLIC_KEY = 'zero-trust:public';
export const MIN_TRUST_SCORE_KEY = 'zero-trust:min-trust-score';

/** Marks a route as public: no credentials needed, but IP rate limits and blocks still apply. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_KEY, true);

/** Minimum trust score (0-100) a session needs on this route. Any value above 0 marks it sensitive. */
export const MinTrustScore = (score: number): MethodDecorator & ClassDecorator => {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError('MinTrustScore expects a number between 0 and 100');
  }
  return SetMetadata(MIN_TRUST_SCORE_KEY, score);
};
