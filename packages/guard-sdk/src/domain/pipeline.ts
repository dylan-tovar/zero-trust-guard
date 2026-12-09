import type { ResolvedOptions } from '../config/options';
import type { AccessTokenVerifier } from '../ports/access-token-verifier';
import { systemClock, type Clock } from '../ports/clock';
import { StateUnavailableError, type StateStore } from '../ports/state-store';
import { verifyDpopProof } from './dpop';
import { buildHtu } from './htu';
import { IpPreLimiter } from './ip-pre-limiter';
import type { Reason } from './reasons';
import type { RoutePolicy } from './route-policy';

/** The slice of a request the pipeline needs. The Nest guard builds it. */
export interface PipelineRequest {
  readonly method: string;
  readonly path: string;
  readonly ip?: string;
  /** Session id from `options.sessionId`, when configured. */
  readonly sid?: string;
  readonly authorization?: string;
  readonly dpop?: string | string[];
}

export interface Decision {
  readonly outcome: 'allow' | 'reject';
  /** Set only when `outcome` is `reject`. */
  readonly reason?: Reason;
  /** A check failed but the mode does not enforce it (observe, or checks the mode skips). */
  readonly wouldReject: boolean;
  readonly wouldRejectReason?: Reason;
  /** Allowed only because the failure policy says to fail open. */
  readonly degraded?: boolean;
  readonly sid?: string;
  readonly sub?: string;
  readonly score?: number | null;
  /** Thumbprint of the DPoP key, once its proof was validated. */
  readonly jkt?: string;
}

export interface PipelineDeps {
  readonly options: ResolvedOptions;
  readonly tokens?: AccessTokenVerifier;
  readonly store: StateStore;
  readonly clock?: Clock;
  readonly ipLimiter?: IpPreLimiter;
  /** Injectable for tests; defaults to the real DPoP validation. */
  readonly verifyProof?: typeof verifyDpopProof;
}

const AUTH_DPOP = /^DPoP ([^\s]+)$/i;

/**
 * The ordered validation steps. Cheap local checks run before Redis,
 * so invalid proofs never create keys. Which failures reject, and which are
 * only recorded as `wouldReject`, depends on the mode:
 *
 * | check                         | observe | rate-limit | full   |
 * | ----------------------------- | ------- | ---------- | ------ |
 * | IP / session limit, blocks    | records | enforces   | enforces |
 * | token, DPoP, anti-replay      | skipped | skipped    | enforces |
 * | route score                   | records | skipped    | enforces |
 */
export class ValidationPipeline {
  private readonly clock: Clock;
  private readonly ipLimiter: IpPreLimiter;
  private readonly verifyProof: typeof verifyDpopProof;

  constructor(private readonly deps: PipelineDeps) {
    this.clock = deps.clock ?? systemClock;
    this.ipLimiter = deps.ipLimiter ?? new IpPreLimiter({
      limit: deps.options.rate.ipLimit,
      windowSeconds: deps.options.rate.windowSeconds,
    }, this.clock);
    this.verifyProof = deps.verifyProof ?? verifyDpopProof;
  }

  async run(req: PipelineRequest, policy: RoutePolicy): Promise<Decision> {
    const { options, store } = this.deps;
    const mode = options.mode;
    const enforceState = mode !== 'observe';
    const enforceCreds = mode === 'full';

    let sid = req.sid;
    let sub: string | undefined;
    let jkt: string | undefined;
    let score: number | null | undefined;
    let degraded = false;
    let rejected: Reason | undefined;
    let flagged: Reason | undefined;

    /** Registers a failed check. Returns true when the request must stop here. */
    const violate = (reason: Reason, enforced: boolean): boolean => {
      if (enforced) {
        rejected = reason;
        return true;
      }
      flagged ??= reason;
      return false;
    };
    const done = (): Decision =>
      rejected
        ? { outcome: 'reject', reason: rejected, wouldReject: false, sid, sub, jkt }
        : { outcome: 'allow', wouldReject: flagged !== undefined, wouldRejectReason: flagged, degraded, sid, sub, score, jkt };

    // 1. Cheap per-IP pre-limit, before any signature work.
    if (req.ip && !this.ipLimiter.allow(req.ip) && violate('rate_limited', enforceState)) return done();

    // 2-4. Access token and DPoP proof (full mode, non-public routes).
    let jti: { jkt: string; id: string } | undefined;
    if (enforceCreds && policy.kind !== 'public') {
      const match = req.authorization ? AUTH_DPOP.exec(req.authorization) : null;
      if (!match || !this.deps.tokens) {
        violate('invalid_token', true);
        return done();
      }
      const verified = await this.deps.tokens.verify(match[1]!, { requireBinding: true });
      if (!verified.ok || !verified.token.jkt) {
        violate('invalid_token', true);
        return done();
      }
      const proof = typeof req.dpop === 'string' && req.dpop.length > 0 ? req.dpop : undefined;
      if (!proof) {
        violate('invalid_dpop', true);
        return done();
      }
      const checked = await this.verifyProof(proof, {
        method: req.method,
        htu: buildHtu(options.publicOrigin!, req.path),
        accessToken: match[1]!,
        expectedJkt: verified.token.jkt,
        now: this.clock.now(),
        iatToleranceSeconds: options.dpop.iatToleranceSeconds,
        algorithms: options.dpop.algorithms,
      });
      if (!checked.ok) {
        violate(checked.reason, true);
        return done();
      }
      // The signed `sid` is the only trustworthy one: `options.sessionId` may read client-controlled input.
      sid = verified.token.sid ?? sid;
      sub = verified.token.sub;
      jti = { jkt: checked.jkt, id: checked.jti };
      jkt = checked.jkt;
    }

    // 5. Atomic Redis step: blocks, replay, rate limit, score read.
    let state;
    try {
      state = await store.checkAndRecord({
        ip: req.ip,
        sid,
        sub,
        jti,
        rate: { limit: options.rate.limit, windowSeconds: options.rate.windowSeconds },
        jtiTtlSeconds: options.dpop.jtiTtlSeconds,
      });
    } catch (error) {
      if (!(error instanceof StateUnavailableError)) throw error;
      if (policy.kind === 'public' || options.onEngineDown === 'fail-open') degraded = true;
      else violate('redis_unavailable', enforceState);
      return done();
    }
    if (state.status !== 'ok') {
      const reason: Reason =
        state.status === 'replay' ? 'replay' : state.status === 'rate' ? 'rate_limited' : 'blocked';
      violate(reason, state.status === 'replay' ? enforceCreds : enforceState);
      return done();
    }

    // 6. Route score (sensitive routes only; rate-limit mode does not use it).
    if (policy.kind === 'sensitive' && mode !== 'rate-limit') {
      const own = state.score ?? (state.engineAlive ? 100 : null);
      // A restricted account cannot start over with a new session: its cap wins over a better score. With the
      // engine down and no score, a cap too low for this route still refuses, whatever the failure policy says.
      const cap = state.restrictedScore;
      const effective =
        own !== null ? Math.min(own, cap ?? own) : cap !== undefined && cap < policy.minScore ? cap : null;
      score = effective;
      if (effective === null) {
        if (options.onEngineDown === 'fail-open') degraded = true;
        else violate('engine_down', enforceCreds);
      } else if (effective < policy.minScore) {
        violate('low_score', enforceCreds);
      }
    }
    return done();
  }
}
