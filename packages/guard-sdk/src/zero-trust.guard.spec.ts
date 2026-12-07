import 'reflect-metadata';
import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { validateOptions } from './config/validate-options';
import type { Decision, PipelineRequest, ValidationPipeline } from './domain/pipeline';
import type { RoutePolicy } from './domain/route-policy';
import { MinTrustScore, Public } from './nest/decorators';
import type { EventSink } from './ports/event-sink';
import { ZeroTrustGuard } from './zero-trust.guard';

class Ctrl {
  @MinTrustScore(70) sensitive() {}
  @Public() open() {}
  plain() {}
}

const allow: Decision = { outcome: 'allow', wouldReject: false };

function setup(decision: Decision | Error = allow, opts: Partial<Parameters<typeof validateOptions>[0]> = {}, sink?: EventSink) {
  const options = validateOptions({ redis: { url: 'redis://x' }, ...opts });
  const run = vi.fn(async (_r: PipelineRequest, _p: RoutePolicy) => {
    if (decision instanceof Error) throw decision;
    return decision;
  });
  const emit = vi.fn();
  const guard = new ZeroTrustGuard(options, { run } as unknown as ValidationPipeline, sink ?? { emit }, new Reflector());
  const res = { setHeader: vi.fn() };
  const ctx = (handler: () => void, req: Record<string, unknown> = {}, type = 'http') =>
    ({
      getType: () => type,
      getHandler: () => handler,
      getClass: () => Ctrl,
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/api/transfers?token=secret#x',
          ip: '1.2.3.4',
          headers: { authorization: 'DPoP tok', dpop: 'proof' },
          ...req,
        }),
        getResponse: () => res,
      }),
    }) as unknown as ExecutionContext;
  return { guard, run, emit, res, ctx };
}

describe('ZeroTrustGuard', () => {
  it('allows and builds the pipeline request from the HTTP request', async () => {
    const { guard, run, ctx } = setup(allow, { sessionId: (r) => r.headers['x-sid'] as string });
    const c = ctx(Ctrl.prototype.plain, { headers: { authorization: 'DPoP tok', dpop: 'proof', 'x-sid': 's9' } });
    expect(await guard.canActivate(c)).toBe(true);
    expect(run).toHaveBeenCalledWith(
      { method: 'POST', path: '/api/transfers', ip: '1.2.3.4', sid: 's9', authorization: 'DPoP tok', dpop: 'proof' },
      { kind: 'low-risk', minScore: 0 },
    );
  });

  it.each([
    ['sensitive', Ctrl.prototype.sensitive, { kind: 'sensitive', minScore: 70 }],
    ['open', Ctrl.prototype.open, { kind: 'public', minScore: 0 }],
  ])('passes the %s route policy', async (_n, handler, policy) => {
    const { guard, run, ctx } = setup();
    await guard.canActivate(ctx(handler));
    expect(run.mock.calls[0]![1]).toEqual(policy);
  });

  it.each([
    ['invalid_token', 401, 'unauthorized'],
    ['blocked', 403, 'forbidden'],
    ['rate_limited', 429, 'too_many_requests'],
    ['engine_down', 503, 'service_unavailable'],
  ] as const)('rejects with %s as %i', async (reason, status, error) => {
    const { guard, ctx } = setup({ outcome: 'reject', reason, wouldReject: false });
    const err = await guard.canActivate(ctx(Ctrl.prototype.plain)).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(status);
    expect(err.getResponse()).toEqual({ error, reason });
  });

  it('sets Retry-After on 429 only', async () => {
    const a = setup({ outcome: 'reject', reason: 'rate_limited', wouldReject: false });
    await a.guard.canActivate(a.ctx(Ctrl.prototype.plain)).catch(() => undefined);
    expect(a.res.setHeader).toHaveBeenCalledWith('Retry-After', 60);
    const b = setup({ outcome: 'reject', reason: 'blocked', wouldReject: false });
    await b.guard.canActivate(b.ctx(Ctrl.prototype.plain)).catch(() => undefined);
    expect(b.res.setHeader).not.toHaveBeenCalled();
  });

  it('emits an event for accepted and rejected requests, without query or secrets', async () => {
    for (const d of [allow, { outcome: 'reject', reason: 'replay', wouldReject: false } as Decision]) {
      const { guard, emit, ctx } = setup(d);
      await guard.canActivate(ctx(Ctrl.prototype.plain)).catch(() => undefined);
      expect(emit).toHaveBeenCalledTimes(1);
      const event = emit.mock.calls[0]![0];
      expect(event).toMatchObject({ path: '/api/transfers', decision: d.outcome, route_kind: 'low-risk' });
      expect(JSON.stringify(event)).not.toMatch(/secret|tok|proof/);
    }
  });

  it('marks would_reject in the event', async () => {
    const { guard, emit, ctx } = setup({ outcome: 'allow', wouldReject: true, wouldRejectReason: 'low_score' });
    await guard.canActivate(ctx(Ctrl.prototype.sensitive));
    expect(emit.mock.calls[0]![0]).toMatchObject({ would_reject: true, would_reject_reason: 'low_score' });
  });

  it('a failing sink never breaks the request', async () => {
    const sync = setup(allow, {}, { emit: () => { throw new Error('x'); } });
    expect(await sync.guard.canActivate(sync.ctx(Ctrl.prototype.plain))).toBe(true);
    const async_ = setup(allow, {}, { emit: () => Promise.reject(new Error('x')) });
    expect(await async_.guard.canActivate(async_.ctx(Ctrl.prototype.plain))).toBe(true);
  });

  it('observe mode swallows unexpected pipeline errors; other modes surface them', async () => {
    const obs = setup(new Error('bug'), { mode: 'observe' });
    expect(await obs.guard.canActivate(obs.ctx(Ctrl.prototype.plain))).toBe(true);
    const rl = setup(new Error('bug'), { mode: 'rate-limit' });
    await expect(rl.guard.canActivate(rl.ctx(Ctrl.prototype.plain))).rejects.toThrow('bug');
  });

  it('ignores non-HTTP contexts', async () => {
    const { guard, run, ctx } = setup();
    expect(await guard.canActivate(ctx(Ctrl.prototype.plain, {}, 'rpc'))).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });
});
