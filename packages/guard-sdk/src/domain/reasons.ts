/** Why a request was (or would have been) rejected. Part of the public response contract. */
export type Reason =
  | 'invalid_token'
  | 'invalid_dpop'
  | 'dpop_mismatch'
  | 'replay'
  | 'blocked'
  | 'low_score'
  | 'rate_limited'
  | 'redis_unavailable'
  | 'engine_down';

export const REASON_STATUS: Readonly<Record<Reason, 401 | 403 | 429 | 503>> = {
  invalid_token: 401,
  invalid_dpop: 401,
  dpop_mismatch: 401,
  replay: 401,
  blocked: 403,
  low_score: 403,
  rate_limited: 429,
  redis_unavailable: 503,
  engine_down: 503,
};

const ERROR_BY_STATUS = {
  401: 'unauthorized',
  403: 'forbidden',
  429: 'too_many_requests',
  503: 'service_unavailable',
} as const;

export interface ErrorBody {
  readonly error: (typeof ERROR_BY_STATUS)[keyof typeof ERROR_BY_STATUS];
  readonly reason: Reason;
}

export function toErrorBody(reason: Reason): ErrorBody {
  return { error: ERROR_BY_STATUS[REASON_STATUS[reason]], reason };
}
