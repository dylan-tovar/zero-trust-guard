import 'reflect-metadata';
import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { validateOptions } from './config/validate-options';
import type { Decision, PipelineRequest, ValidationPipeline } from './domain/pipeline';
import type { RoutePolicy } from './domain/route-policy';
import { LoginRoute, MinTrustScore, Public } from './nest/decorators';
import type { EventSink } from './ports/event-sink';
import { ZeroTrustGuard } from './zero-trust.guard';

class Ctrl {
  @MinTrustScore(70) sensitive() {}
  @Public() open() {}
  @LoginRoute({ account: (req) => (req.body as { email?: string } | undefined)?.email }) login() {}
  @LoginRoute({ account: () => { throw new Error('boom'); } }) brokenLogin() {}
  plain() {}
}

const allow: Decision = { outcome: 'allow', wouldReject: false };

function setup(decision: Decision | Error = allow, opts: Partial<Parameters<typeof validateOptions>[0]> = {}, sink?: EventSink, response?: object) {
  const options = validateOptions({ redis: { url: 'redis://x' }, ...opts });
  const run = vi.fn(async (_r: PipelineRequest, _p: RoutePolicy) => {
    if (decision instanceof Error) throw decision;
    return decision;
  });
  const emit = vi.fn();
  const guard = new ZeroTrustGuard(options, { run } as unknown as ValidationPipeline, sink ?? { emit }, new Reflector());
  const res = response ?? { setHeader: vi.fn() };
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
  return { guard, run, emit, res: res as { setHeader: ReturnType<typeof vi.fn> }, ctx };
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

  describe('login routes', () => {
    const emitted = async (handler: () => void, req: Record<string, unknown> = {}) => {
      const { guard, emit, run, ctx } = setup();
      await guard.canActivate(ctx(handler, { originalUrl: '/auth/login', ...req }));
      return { event: emit.mock.calls[0]![0], policy: run.mock.calls[0]![1] };
    };

    it('runs as a public route and marks the event, with a hash of the account instead of the account', async () => {
      const { event, policy } = await emitted(Ctrl.prototype.login, { body: { email: 'Ana@Example.com ' } });
      expect(policy).toEqual({ kind: 'public', minScore: 0 });
      expect(event.login).toBe(true);
      expect(event.account).toMatch(/^[0-9a-f]{16}$/);
      expect(JSON.stringify(event)).not.toMatch(/ana@example/i);
    });

    it('gives the same hash for the same account however it is written', async () => {
      const a = await emitted(Ctrl.prototype.login, { body: { email: 'Ana@Example.com ' } });
      const b = await emitted(Ctrl.prototype.login, { body: { email: 'ana@example.com' } });
      expect(a.event.account).toBe(b.event.account);
    });

    it('still reports the login without an account when there is none, or the extractor fails', async () => {
      expect((await emitted(Ctrl.prototype.login, { body: {} })).event).toMatchObject({ login: true });
      expect((await emitted(Ctrl.prototype.login, { body: {} })).event).not.toHaveProperty('account');
      const broken = await emitted(Ctrl.prototype.brokenLogin);
      expect(broken.event.login).toBe(true);
      expect(broken.event).not.toHaveProperty('account');
    });

    it('leaves ordinary routes without login fields', async () => {
      const { event } = await emitted(Ctrl.prototype.plain);
      expect(event).not.toHaveProperty('login');
      expect(event).not.toHaveProperty('account');
    });
  });

  describe('resource', () => {
    const resourceOf = async (originalUrl: string) => {
      const { guard, emit, ctx } = setup();
      await guard.canActivate(ctx(Ctrl.prototype.plain, { originalUrl }));
      return emit.mock.calls[0]![0].resource as string | undefined;
    };

    it('tells apart requests that differ only in the query string, without sending the query', async () => {
      const one = await resourceOf('/orders?id=1&secret=hunter2');
      const two = await resourceOf('/orders?id=2&secret=hunter2');
      expect(one).toMatch(/^[0-9a-f]{16}$/);
      expect(one).not.toBe(two);
    });

    it('is the same for the same query in another parameter order', async () => {
      expect(await resourceOf('/orders?a=1&b=2')).toBe(await resourceOf('/orders?b=2&a=1'));
    });

    it('is absent when the request has no query, so the path stays the resource', async () => {
      expect(await resourceOf('/orders/42')).toBeUndefined();
      expect(await resourceOf('/orders/42?')).toBeUndefined();
    });
  });

  it('marks would_reject in the event', async () => {
    const { guard, emit, ctx } = setup({ outcome: 'allow', wouldReject: true, wouldRejectReason: 'low_score' });
    await guard.canActivate(ctx(Ctrl.prototype.sensitive));
    expect(emit.mock.calls[0]![0]).toMatchObject({ would_reject: true, would_reject_reason: 'low_score' });
  });

  it.each([
    ['DPoP xyz.def.ghi', 'dpop'],
    ['dpop xyz', 'dpop'],
    ['Bearer xyz.def.ghi', 'bearer'],
    ['Basic dXNlcjpwYXNz', 'other'],
    [undefined, 'none'],
  ])('reports the auth scheme of %s as %s, never the credential', async (authorization, scheme) => {
    const { guard, emit, ctx } = setup();
    await guard.canActivate(ctx(Ctrl.prototype.plain, { headers: { authorization } }));
    const event = emit.mock.calls[0]![0];
    expect(event.auth_scheme).toBe(scheme);
    // The credential must not be hex: the random event id would match it now and then.
    expect(JSON.stringify(event)).not.toMatch(/xyz|dXNlcjpwYXNz/);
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

  describe('events carry what the response did', () => {
    /** A response that behaves like Node's: it can be finished or aborted, and says so when it closes. */
    const response = (statusCode = 200) => Object.assign(new EventEmitter(), { statusCode, writableFinished: true, setHeader: vi.fn() });

    it('waits for the response to close, then reports the status the client received and the time taken', async () => {
      const res = response();
      const { guard, emit, ctx } = setup(allow, {}, undefined, res);
      await guard.canActivate(ctx(Ctrl.prototype.plain));
      expect(emit).not.toHaveBeenCalled(); // the handler has not answered yet
      res.statusCode = 404; // the route handler's own answer
      res.emit('close');
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit.mock.calls[0]![0]).toMatchObject({ status: 404, decision: 'allow' });
      expect(emit.mock.calls[0]![0].latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('reports the SDK own rejection with its status', async () => {
      const res = response(403);
      const { guard, emit, ctx } = setup({ outcome: 'reject', reason: 'blocked', wouldReject: false }, {}, undefined, res);
      await guard.canActivate(ctx(Ctrl.prototype.plain)).catch(() => undefined);
      res.emit('close');
      expect(emit.mock.calls[0]![0]).toMatchObject({ status: 403, decision: 'reject', reason: 'blocked' });
    });

    it('reports 499 when the client left before the answer was sent', async () => {
      const res = response();
      res.writableFinished = false;
      const { guard, emit, ctx } = setup(allow, {}, undefined, res);
      await guard.canActivate(ctx(Ctrl.prototype.plain));
      res.emit('close');
      expect(emit.mock.calls[0]![0].status).toBe(499);
    });

    it('still emits when the client left before the guard finished and the response already closed', async () => {
      const res = Object.assign(response(), { destroyed: true, writableFinished: false });
      const { guard, emit, ctx } = setup(allow, {}, undefined, res);
      await guard.canActivate(ctx(Ctrl.prototype.plain));
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit.mock.calls[0]![0].status).toBe(499);
    });

    it('emits once, even if the response closes twice', async () => {
      const res = response();
      const { guard, emit, ctx } = setup(allow, {}, undefined, res);
      await guard.canActivate(ctx(Ctrl.prototype.plain));
      res.emit('close');
      res.emit('close');
      expect(emit).toHaveBeenCalledTimes(1);
    });

    it('still emits right away, without status, when the response cannot say when it closes', async () => {
      const { guard, emit, ctx } = setup();
      await guard.canActivate(ctx(Ctrl.prototype.plain));
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit.mock.calls[0]![0]).not.toHaveProperty('status');
    });

    it('adds an id per request, the route template, the user agent, the key thumbprint and the SDK version', async () => {
      const { guard, emit, ctx } = setup({ ...allow, jkt: 'thumb' });
      const req = { route: { path: '/transfers/:id' }, headers: { 'user-agent': 'x'.repeat(400) } };
      await guard.canActivate(ctx(Ctrl.prototype.plain, req));
      await guard.canActivate(ctx(Ctrl.prototype.plain, req));
      const [a, b] = emit.mock.calls.map((c) => c[0]);
      expect(a).toMatchObject({ route: '/transfers/:id', jkt: 'thumb', sdkVersion: expect.stringMatching(/^\d+\.\d+\.\d+/) });
      expect(a.userAgent).toHaveLength(256);
      expect(a.eventId).toMatch(/^[0-9a-f-]{36}$/);
      expect(a.eventId).not.toBe(b.eventId);
    });

    it('never puts the authorization header or the proof in the event', async () => {
      const { guard, emit, ctx } = setup();
      await guard.canActivate(ctx(Ctrl.prototype.plain, { headers: { authorization: 'DPoP tok-secret', dpop: 'proof-secret' } }));
      expect(JSON.stringify(emit.mock.calls[0]![0])).not.toMatch(/secret/);
    });
  });
});
