import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ZERO_TRUST_OPTIONS, type ResolvedOptions, type ZeroTrustRequest } from './config/options';
import type { Decision, ValidationPipeline } from './domain/pipeline';
import { REASON_STATUS, toErrorBody } from './domain/reasons';
import type { RoutePolicy } from './domain/route-policy';
import type { EventSink } from './ports/event-sink';
import { resolveRoutePolicy } from './nest/route-policy';
import { ZERO_TRUST_EVENT_SINK, ZERO_TRUST_PIPELINE } from './nest/tokens';

interface HttpRequestLike {
  method: string;
  originalUrl?: string;
  url?: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}
interface HttpResponseLike {
  setHeader?(name: string, value: string | number): unknown;
}

function pathOf(req: HttpRequestLike): string {
  const url = req.originalUrl ?? req.url ?? '/';
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

function header(req: HttpRequestLike, name: string): string | string[] | undefined {
  return req.headers[name];
}

@Injectable()
export class ZeroTrustGuard implements CanActivate {
  private readonly logger = new Logger(ZeroTrustGuard.name);

  constructor(
    @Inject(ZERO_TRUST_OPTIONS) private readonly options: ResolvedOptions,
    @Inject(ZERO_TRUST_PIPELINE) private readonly pipeline: ValidationPipeline,
    @Inject(ZERO_TRUST_EVENT_SINK) private readonly sink: EventSink,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;

    const http = context.switchToHttp();
    const req = http.getRequest<HttpRequestLike>();
    const res = http.getResponse<HttpResponseLike>();

    const path = pathOf(req);
    const authorization = header(req, 'authorization');
    const zt: ZeroTrustRequest = { method: req.method, path, ip: req.ip, headers: req.headers };
    const policy = resolveRoutePolicy(
      (key, targets) => this.reflector.getAllAndOverride(key, targets as never),
      [context.getHandler(), context.getClass()],
    );

    let decision: Decision;
    try {
      decision = await this.pipeline.run(
        {
          method: req.method,
          path,
          ip: req.ip,
          sid: this.options.sessionId?.(zt),
          authorization: typeof authorization === 'string' ? authorization : undefined,
          dpop: header(req, 'dpop'),
        },
        policy,
      );
    } catch (error) {
      // A bug or unexpected failure. Observe mode promises never to reject.
      this.logger.error(`pipeline failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      if (this.options.mode === 'observe') return true;
      throw error;
    }

    this.report(decision, req, path, policy);

    if (decision.outcome === 'allow') return true;
    const reason = decision.reason!;
    if (reason === 'rate_limited') res.setHeader?.('Retry-After', this.options.rate.windowSeconds);
    throw new HttpException(toErrorBody(reason), REASON_STATUS[reason]);
  }

  /** Step 8: the event goes out whether the request is accepted or rejected. */
  private report(decision: Decision, req: HttpRequestLike, path: string, policy: RoutePolicy): void {
    try {
      const result = this.sink.emit({
        ts: new Date().toISOString(),
        mode: this.options.mode,
        method: req.method,
        path,
        decision: decision.outcome,
        reason: decision.reason,
        would_reject: decision.wouldReject,
        would_reject_reason: decision.wouldRejectReason,
        degraded: decision.degraded ?? false,
        sid: decision.sid,
        ip: req.ip,
        route_kind: policy.kind,
      });
      if (result instanceof Promise) result.catch(() => this.logger.warn('event sink failed'));
    } catch {
      this.logger.warn('event sink failed');
    }
  }
}
