import { describe, expect, it } from 'vitest';
import { REASON_STATUS, toErrorBody } from './reasons';

describe('reasons', () => {
  it('maps every reason to its HTTP status', () => {
    expect(REASON_STATUS).toEqual({
      invalid_token: 401,
      invalid_dpop: 401,
      dpop_mismatch: 401,
      replay: 401,
      blocked: 403,
      low_score: 403,
      rate_limited: 429,
      redis_unavailable: 503,
      engine_down: 503,
    });
  });

  it('builds the error body with a reason code', () => {
    expect(toErrorBody('replay')).toEqual({ error: 'unauthorized', reason: 'replay' });
    expect(toErrorBody('blocked')).toEqual({ error: 'forbidden', reason: 'blocked' });
    expect(toErrorBody('rate_limited')).toEqual({ error: 'too_many_requests', reason: 'rate_limited' });
    expect(toErrorBody('engine_down')).toEqual({ error: 'service_unavailable', reason: 'engine_down' });
  });
});
