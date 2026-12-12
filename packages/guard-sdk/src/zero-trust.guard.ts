import {
  CanActivate,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Reflector } from '@nestjs/core';
import { LOGIN_KEY, type LoginRouteOptions } from './nest/decorators';
import { ZERO_TRUST_OPTIONS, type ResolvedOptions, type ZeroTrustRequest } from './config/options';
import type { Decision, ValidationPipeline } from './domain/pipeline';
import { REASON_STATUS, toErrorBody } from './domain/reasons';
import type { RoutePolicy } from './domain/route-policy';
import type { AuthScheme, EventSink, GuardEventRecord } from './ports/event-sink';
import { opaqueId } from './domain/opaque-id';
import { resourceOf } from './domain/resource';
import { resolveRoutePolicy } from './nest/route-policy';
import { ZERO_TRUST_EVENT_SINK, ZERO_TRUST_PIPELINE } from './nest/tokens';
import { SDK_VERSION } from './version';

interface HttpRequestLike {
  method: string;
  originalUrl?: string;
  /** Present when the app parses bodies; only a login route's account extractor reads it. */
  body?: unknown;
  url?: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  /** The matched route template: Express sets `route.path`, Fastify `routeOptions.url`. */
  route?: { path?: unknown };
  routeOptions?: { url?: unknown };
}
/** Node's HTTP response, which is what Express hands to a guard. */
interface NodeResponseLike {
  statusCode?: number;
  writableFinished?: boolean;
  /** True once the connection is gone: the `close` event may already have fired. */
  destroyed?: boolean;
  closed?: boolean;
  setHeader?(name: string, value: string | number): unknown;
  /** Present on Node's HTTP responses; used to learn the final status. */
  once?(event: 'close', listener: () => void): unknown;
}
/** Fastify hands the guard a reply that wraps Node's response in `raw` and sets headers with `header`. */
interface HttpResponseLike extends NodeResponseLike {
  raw?: NodeResponseLike;
  header?(name: string, value: string | number): unknown;
}

function setResponseHeader(res: HttpResponseLike, name: string, value: string | number): void {
  if (res.setHeader) res.setHeader(name, value);
  else res.header?.(name, value);
}

/** An email or a username is never this long; a longer value is junk, and hashing it would only cost work. */
const MAX_ACCOUNT_LENGTH = 512;

/** nginx's code for a client that left before the answer: there is no real status to report. */
const CLIENT_CLOSED = 499;

function pathOf(req: HttpRequestLike): string {
  const url = req.originalUrl ?? req.url ?? '/';
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** The scheme only: the credential never leaves this function. */
function authScheme(authorization: string | string[] | undefined): AuthScheme {
  if (typeof authorization !== 'string' || authorization.length === 0) return 'none';
  if (/^DPoP\s/i.test(authorization)) return 'dpop';
  if (/^Bearer\s/i.test(authorization)) return 'bearer';
  return 'other';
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

    const startedAt = performance.now();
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

    const login = this.reflector.getAllAndOverride<LoginRouteOptions | undefined>(LOGIN_KEY, [context.getHandler(), context.getClass()]);
    const account = login ? this.accountOf(login, req, zt) : undefined;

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

    this.report(decision, req, res, path, policy, startedAt, login !== undefined, account);

    if (decision.outcome === 'allow') return true;
    const reason = decision.reason!;
    if (reason === 'rate_limited') setResponseHeader(res, 'Retry-After', this.options.rate.windowSeconds);
    throw new HttpException(toErrorBody(reason), REASON_STATUS[reason]);
  }

  /**
   * Step 8: the event goes out whether the request is accepted or rejected. On Node's HTTP server it goes
   * out as the response closes, so it carries the status the client really got (a handler's own 404 included)
   * and the total time. Anywhere else it goes out right away, without those two fields.
   */
  private report(decision: Decision, req: HttpRequestLike, res: HttpResponseLike, path: string, policy: RoutePolicy, startedAt: number, login = false, account?: string): void {
    const userAgent = req.headers['user-agent'];
    const resource = resourceOf(path, req.originalUrl ?? req.url ?? '');
    const route = req.route?.path ?? req.routeOptions?.url;
    const record: GuardEventRecord = {
      eventId: randomUUID(),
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
      ...(decision.sub !== undefined && { sub: decision.sub }),
      ip: req.ip,
      route_kind: policy.kind,
      auth_scheme: authScheme(req.headers['authorization']),
      ...(typeof route === 'string' && { route }),
      ...(login && { login: true as const }),
      ...(account !== undefined && { account }),
      ...(resource !== undefined && { resource }),
      ...(typeof userAgent === 'string' && { userAgent: userAgent.slice(0, 256) }),
      ...(decision.jkt !== undefined && { jkt: decision.jkt }),
      sdkVersion: SDK_VERSION,
    };
    const response: NodeResponseLike = res.raw ?? res;
    if (typeof response.once !== 'function') {
      this.send(record);
      return;
    }
    const sendFinal = () =>
      this.send({
        ...record,
        status: response.writableFinished ? response.statusCode : CLIENT_CLOSED,
        latencyMs: Math.round(performance.now() - startedAt),
      });
    // A client that left while the guard was working has already closed the response: waiting for the event would lose the record.
    if (response.destroyed === true || response.closed === true) sendFinal();
    else response.once('close', sendFinal);
  }

  /** The account of a login attempt as an opaque hash. An extractor that fails must never fail the request. */
  private accountOf(login: LoginRouteOptions, req: HttpRequestLike, zt: ZeroTrustRequest): string | undefined {
    try {
      const raw = login.account?.({ ...zt, body: req.body });
      if (typeof raw !== 'string') return undefined;
      const normalized = raw.trim().toLowerCase();
      if (normalized.length === 0 || normalized.length > MAX_ACCOUNT_LENGTH) return undefined;
      return opaqueId(`account:${normalized}`);
    } catch {
      this.logger.warn('the login account extractor failed');
      return undefined;
    }
  }

  private send(record: GuardEventRecord): void {
    try {
      const result = this.sink.emit(record);
      if (result instanceof Promise) result.catch(() => this.logger.warn('event sink failed'));
    } catch {
      this.logger.warn('event sink failed');
    }
  }
}
