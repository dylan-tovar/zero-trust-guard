import { jwtVerify, type JWSAlgorithm, type JWTPayload } from 'jose';
import type { ResolvedOptions } from '../config/options';
import type { AccessTokenResult, AccessTokenVerifier } from '../ports/access-token-verifier';
import { systemClock, type Clock } from '../ports/clock';

const THUMBPRINT = /^[A-Za-z0-9_-]{43}$/; // base64url SHA-256

export class JoseAccessTokenVerifier implements AccessTokenVerifier {
  private readonly config: NonNullable<ResolvedOptions['accessToken']>;
  private readonly algorithms: JWSAlgorithm[];

  constructor(
    options: Pick<ResolvedOptions, 'accessToken' | 'dpop'>,
    private readonly clock: Clock = systemClock,
  ) {
    if (!options.accessToken) throw new Error('[zero-trust] accessToken options are required');
    this.config = options.accessToken;
    // Explicit allow-list: never let the token pick its own algorithm.
    this.algorithms = [...(this.config.algorithms ?? options.dpop.algorithms)] as JWSAlgorithm[];
  }

  async verify(token: string, opts: { requireBinding: boolean }): Promise<AccessTokenResult> {
    try {
      const { payload } = await jwtVerify(token, this.config.key as never, {
        issuer: this.config.issuer,
        audience: this.config.audience,
        algorithms: this.algorithms,
        requiredClaims: ['exp'],
        currentDate: this.clock.now(),
      });
      const jkt = boundThumbprint(payload);
      if (opts.requireBinding && !jkt) return { ok: false, reason: 'invalid_token' };
      return {
        ok: true,
        token: {
          sub: typeof payload.sub === 'string' ? payload.sub : undefined,
          sid: typeof payload.sid === 'string' ? payload.sid : undefined,
          jkt,
        },
      };
    } catch {
      // Any failure (signature, claims, malformed input) is the same answer to the caller.
      return { ok: false, reason: 'invalid_token' };
    }
  }
}

function boundThumbprint(payload: JWTPayload): string | undefined {
  const cnf = payload.cnf;
  if (typeof cnf !== 'object' || cnf === null) return undefined;
  const jkt = (cnf as { jkt?: unknown }).jkt;
  return typeof jkt === 'string' && THUMBPRINT.test(jkt) ? jkt : undefined;
}
