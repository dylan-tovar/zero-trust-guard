import { describe, expect, it, vi } from 'vitest';
import { validateOptions } from '../config/validate-options';
import type { ZeroTrustMode, ZeroTrustOptions } from '../config/options';
import type { AccessTokenVerifier } from '../ports/access-token-verifier';
import { StateUnavailableError, type StateCheckInput, type StateCheckResult, type StateStore } from '../ports/state-store';
import type { DpopResult } from './dpop';
import { ValidationPipeline, type PipelineRequest } from './pipeline';
import type { RoutePolicy } from './route-policy';

const clock = { now: () => new Date('2026-12-06T12:00:00Z') };
const sensitive: RoutePolicy = { kind: 'sensitive', minScore: 70 };
const lowRisk: RoutePolicy = { kind: 'low-risk', minScore: 0 };
const pub: RoutePolicy = { kind: 'public', minScore: 0 };

const okState: StateCheckResult = { status: 'ok', score: 90, engineAlive: true };
const goodReq: PipelineRequest = {
  method: 'GET',
  path: '/transfers?x=1',
  ip: '1.1.1.1',
  sid: 'sess',
  authorization: 'DPoP tok',
  dpop: 'proof',
};

function setup(
  mode: ZeroTrustMode,
  o: { state?: StateCheckResult | Error; token?: boolean | { jkt?: string; sid?: string; sub?: string }; proof?: DpopResult; options?: Partial<ZeroTrustOptions> } = {},
) {
  const options = validateOptions({
    redis: { url: 'redis://x' },
    mode,
    publicOrigin: 'https://api.test',
    accessToken: { issuer: 'i', audience: 'a', key: new Uint8Array(32) },
    ...o.options,
  });
  const calls: StateCheckInput[] = [];
  const store: StateStore = {
    async checkAndRecord(input) {
      calls.push(input);
      const s = o.state ?? okState;
      if (s instanceof Error) throw s;
      return s;
    },
  };
  const verify = vi.fn(async () =>
    o.token === false
      ? ({ ok: false, reason: 'invalid_token' } as const)
      : ({ ok: true, token: { jkt: 'JKT', ...(typeof o.token === 'object' ? o.token : {}) } } as const),
  );
  const tokens: AccessTokenVerifier = { verify };
  const verifyProof = vi.fn(async (): Promise<DpopResult> => o.proof ?? { ok: true, jkt: 'JKT', jti: 'jti-1' });
  const pipeline = new ValidationPipeline({ options, tokens, store, clock, verifyProof });
  return { pipeline, calls, verify, verifyProof };
}
const down = new StateUnavailableError(new Error('boom'));

describe('mode matrix', () => {
  const cases: [string, StateCheckResult, Record<ZeroTrustMode, [string, string?]>][] = [
    ['rate limit exceeded', { status: 'rate' }, {
      observe: ['allow', 'rate_limited'], 'rate-limit': ['reject', 'rate_limited'], full: ['reject', 'rate_limited'] }],
    ['blocked ip', { status: 'blocked_ip' }, {
      observe: ['allow', 'blocked'], 'rate-limit': ['reject', 'blocked'], full: ['reject', 'blocked'] }],
    ['blocked session', { status: 'blocked_sid' }, {
      observe: ['allow', 'blocked'], 'rate-limit': ['reject', 'blocked'], full: ['reject', 'blocked'] }],
    // Only full mode sends a jti, so a real store reports `replay` there alone.
    ['replay', { status: 'replay' }, {
      observe: ['allow', 'replay'], 'rate-limit': ['allow', 'replay'], full: ['reject', 'replay'] }],
    ['low score (sensitive route)', { status: 'ok', score: 50, engineAlive: true }, {
      observe: ['allow', 'low_score'], 'rate-limit': ['allow'], full: ['reject', 'low_score'] }],
  ];
  it.each(cases)('%s', async (_n, state, expected) => {
    for (const mode of ['observe', 'rate-limit', 'full'] as const) {
      const { pipeline } = setup(mode, { state });
      const d = await pipeline.run(goodReq, sensitive);
      const [outcome, reason] = expected[mode];
      expect(d.outcome, mode).toBe(outcome);
      if (outcome === 'reject') {
        expect(d.reason, mode).toBe(reason);
        expect(d.wouldReject, mode).toBe(false);
      } else {
        expect(d.reason).toBeUndefined();
        expect(d.wouldReject, mode).toBe(reason !== undefined);
        expect(d.wouldRejectReason, mode).toBe(reason);
      }
    }
  });

  it('observe never rejects anything, whatever the state', async () => {
    const states: (StateCheckResult | Error)[] = [{ status: 'rate' }, { status: 'blocked_ip' }, { status: 'replay' }, down];
    for (const state of states) {
      const { pipeline } = setup('observe', { state });
      expect((await pipeline.run({ ...goodReq, authorization: undefined }, sensitive)).outcome).toBe('allow');
    }
  });

  it('observe and rate-limit do not demand or validate credentials', async () => {
    for (const mode of ['observe', 'rate-limit'] as const) {
      const { pipeline, verify, verifyProof, calls } = setup(mode);
      const d = await pipeline.run({ ...goodReq, authorization: undefined, dpop: undefined }, lowRisk);
      expect(d.outcome).toBe('allow');
      expect(verify).not.toHaveBeenCalled();
      expect(verifyProof).not.toHaveBeenCalled();
      expect(calls[0]!.jti).toBeUndefined();
    }
  });
});

describe('credential checks (full mode)', () => {
  it('invalid token -> 401 invalid_token, without touching proof or Redis', async () => {
    const { pipeline, verifyProof, calls } = setup('full', { token: false });
    const d = await pipeline.run(goodReq, lowRisk);
    expect(d).toMatchObject({ outcome: 'reject', reason: 'invalid_token' });
    expect(verifyProof).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['missing', undefined],
    ['Bearer scheme (downgrade)', 'Bearer tok'],
    ['no token', 'DPoP'],
    ['extra parts', 'DPoP a b'],
  ])('authorization %s -> invalid_token', async (_n, authorization) => {
    const { pipeline, verify } = setup('full');
    const d = await pipeline.run({ ...goodReq, authorization }, lowRisk);
    expect(d).toMatchObject({ outcome: 'reject', reason: 'invalid_token' });
    expect(verify).not.toHaveBeenCalled();
  });

  it('accepts the DPoP scheme case-insensitively', async () => {
    const { pipeline } = setup('full');
    expect((await pipeline.run({ ...goodReq, authorization: 'dpop tok' }, lowRisk)).outcome).toBe('allow');
  });

  it.each([['missing', undefined], ['empty', ''], ['repeated', ['a', 'b']]])(
    'DPoP header %s -> invalid_dpop',
    async (_n, dpop) => {
      const { pipeline, calls } = setup('full');
      const d = await pipeline.run({ ...goodReq, dpop }, lowRisk);
      expect(d).toMatchObject({ outcome: 'reject', reason: 'invalid_dpop' });
      expect(calls).toHaveLength(0);
    },
  );

  it.each(['invalid_dpop', 'dpop_mismatch'] as const)('proof failure %s never reaches Redis', async (reason) => {
    const { pipeline, calls } = setup('full', { proof: { ok: false, reason } });
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({ outcome: 'reject', reason });
    expect(calls).toHaveLength(0);
  });

  it('builds htu from the configured public origin, never from headers', async () => {
    const { pipeline, verifyProof } = setup('full');
    await pipeline.run({ ...goodReq, headers: { host: 'evil.test', 'x-forwarded-host': 'evil.test' } } as PipelineRequest, lowRisk);
    expect(verifyProof).toHaveBeenCalledWith('proof', expect.objectContaining({
      htu: 'https://api.test/transfers', method: 'GET', accessToken: 'tok', expectedJkt: 'JKT' }));
  });

  it('passes the verified key and jti to the state check, and the token sid as fallback', async () => {
    const { pipeline, calls } = setup('full', { token: { sid: 'from-token' } });
    await pipeline.run({ ...goodReq, sid: undefined }, lowRisk);
    expect(calls[0]).toMatchObject({ sid: 'from-token', jti: { jkt: 'JKT', id: 'jti-1' }, jtiTtlSeconds: 150 });
  });

  it('the verified token sid wins over a client-chosen sessionId', async () => {
    const { pipeline, calls } = setup('full', { token: { sid: 'from-token' } });
    const d = await pipeline.run({ ...goodReq, sid: 'attacker-picked' }, lowRisk);
    expect(calls[0]!.sid).toBe('from-token');
    expect(d.sid).toBe('from-token');
  });

  it('keeps the sessionId in full mode when the token carries no sid', async () => {
    const { pipeline, calls } = setup('full', { token: {} });
    await pipeline.run({ ...goodReq, sid: 'from-option' }, lowRisk);
    expect(calls[0]!.sid).toBe('from-option');
  });

  it('observe and rate-limit still use sessionId, since no token is verified there', async () => {
    for (const mode of ['observe', 'rate-limit'] as const) {
      const { pipeline, calls } = setup(mode, { token: { sid: 'from-token' } });
      await pipeline.run({ ...goodReq, sid: 'from-option' }, lowRisk);
      expect(calls[0]!.sid, mode).toBe('from-option');
    }
  });
});

describe('score and engine health', () => {
  it('absent score counts as 100 when the heartbeat is alive', async () => {
    const { pipeline } = setup('full', { state: { status: 'ok', score: null, engineAlive: true } });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'allow', score: 100 });
  });

  it('score exactly at the minimum passes', async () => {
    const { pipeline } = setup('full', { state: { status: 'ok', score: 70, engineAlive: true } });
    expect((await pipeline.run(goodReq, sensitive)).outcome).toBe('allow');
  });

  it('low-risk routes ignore the score', async () => {
    const { pipeline } = setup('full', { state: { status: 'ok', score: 1, engineAlive: true } });
    expect((await pipeline.run(goodReq, lowRisk)).outcome).toBe('allow');
  });

  const dead: StateCheckResult = { status: 'ok', score: null, engineAlive: false };
  it('no heartbeat: sensitive 503 engine_down, low-risk and public allowed', async () => {
    const { pipeline } = setup('full', { state: dead });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'reject', reason: 'engine_down' });
    expect((await pipeline.run(goodReq, lowRisk)).outcome).toBe('allow');
    expect((await pipeline.run(goodReq, pub)).outcome).toBe('allow');
  });

  it('a published score is still used when the heartbeat is dead', async () => {
    const { pipeline } = setup('full', { state: { status: 'ok', score: 20, engineAlive: false } });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'reject', reason: 'low_score' });
  });

  it('fail-open policy lets sensitive routes through without heartbeat and flags it', async () => {
    const { pipeline } = setup('full', { state: dead, options: { onEngineDown: 'fail-open' } });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'allow', degraded: true });
  });
});

describe('Redis down', () => {
  it('sensitive and low-risk -> 503 redis_unavailable', async () => {
    for (const policy of [sensitive, lowRisk]) {
      const { pipeline } = setup('full', { state: down });
      expect(await pipeline.run(goodReq, policy)).toMatchObject({ outcome: 'reject', reason: 'redis_unavailable' });
    }
  });
  it('rate-limit mode also fails closed', async () => {
    const { pipeline } = setup('rate-limit', { state: down });
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({ outcome: 'reject', reason: 'redis_unavailable' });
  });
  it('public routes are allowed and flagged as degraded', async () => {
    const { pipeline } = setup('full', { state: down });
    expect(await pipeline.run(goodReq, pub)).toMatchObject({ outcome: 'allow', degraded: true });
  });
  it('fail-open policy allows every route', async () => {
    const { pipeline } = setup('full', { state: down, options: { onEngineDown: 'fail-open' } });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'allow', degraded: true });
  });
  it('observe allows and records would_reject', async () => {
    const { pipeline } = setup('observe', { state: down });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({
      outcome: 'allow', wouldReject: true, wouldRejectReason: 'redis_unavailable' });
  });
  it('unexpected errors are not swallowed', async () => {
    const { pipeline } = setup('full', { state: new Error('bug') });
    await expect(pipeline.run(goodReq, lowRisk)).rejects.toThrow('bug');
  });
});

describe('public routes', () => {
  it('skip credentials but still honour blocks and rate limits', async () => {
    const { pipeline, verify } = setup('full', { state: { status: 'blocked_ip' } });
    const d = await pipeline.run({ ...goodReq, authorization: undefined, dpop: undefined }, pub);
    expect(d).toMatchObject({ outcome: 'reject', reason: 'blocked' });
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('IP pre-limit', () => {
  it('rejects before any signature work once the IP floods', async () => {
    const { pipeline, verify, calls } = setup('full', { options: { rate: { limit: 1, ipLimit: 2 } } });
    for (let i = 0; i < 2; i++) await pipeline.run(goodReq, lowRisk);
    verify.mockClear();
    calls.length = 0;
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({ outcome: 'reject', reason: 'rate_limited' });
    expect(verify).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it('observe only records it', async () => {
    const { pipeline } = setup('observe', { options: { rate: { ipLimit: 1 } } });
    await pipeline.run(goodReq, lowRisk);
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({
      outcome: 'allow', wouldReject: true, wouldRejectReason: 'rate_limited' });
  });
});

describe('account restriction', () => {
  const restricted: StateCheckResult = { status: 'ok', score: null, engineAlive: true, restrictedScore: 50 };

  it('looks up the restriction of the token subject and reports it', async () => {
    const { pipeline, calls } = setup('full', { token: { sub: 'user-1' } });
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({ outcome: 'allow', sub: 'user-1' });
    expect(calls[0]).toMatchObject({ sub: 'user-1' });
  });

  it('caps a new session of a restricted account on sensitive routes', async () => {
    const { pipeline } = setup('full', { token: { sub: 'user-1' }, state: restricted });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'reject', reason: 'low_score' });
  });

  it('still lets a restricted account use low-risk routes', async () => {
    const { pipeline } = setup('full', { token: { sub: 'user-1' }, state: restricted });
    expect(await pipeline.run(goodReq, lowRisk)).toMatchObject({ outcome: 'allow' });
  });

  const engineGone: StateCheckResult = { status: 'ok', score: null, engineAlive: false, restrictedScore: 50 };

  it('keeps the restriction while the engine is down, even failing open', async () => {
    const { pipeline } = setup('full', { token: { sub: 'user-1' }, state: engineGone, options: { onEngineDown: 'fail-open' } });
    expect(await pipeline.run(goodReq, sensitive)).toMatchObject({ outcome: 'reject', reason: 'low_score' });
  });

  it('leaves a route the cap would allow to the engine-down policy', async () => {
    const route: RoutePolicy = { kind: 'sensitive', minScore: 30 };
    const closed = setup('full', { token: { sub: 'user-1' }, state: engineGone, options: { onEngineDown: 'fail-closed' } });
    expect(await closed.pipeline.run(goodReq, route)).toMatchObject({ outcome: 'reject', reason: 'engine_down' });
    const open = setup('full', { token: { sub: 'user-1' }, state: engineGone, options: { onEngineDown: 'fail-open' } });
    expect(await open.pipeline.run(goodReq, route)).toMatchObject({ outcome: 'allow', degraded: true });
  });

  it('never raises a score that is already lower than the cap', async () => {
    const { pipeline } = setup('full', { token: { sub: 'user-1' }, state: { status: 'ok', score: 20, engineAlive: true, restrictedScore: 50 } });
    expect(await pipeline.run(goodReq, { kind: 'sensitive', minScore: 30 })).toMatchObject({ outcome: 'reject', reason: 'low_score' });
  });
});
