import { randomUUID } from 'node:crypto';
import { SignJWT, type CryptoKey, type JWK, type KeyObject } from 'jose';
import type { DpopAlgorithm } from '../config/options';
import { verifyDpopLoginProof } from '../domain/dpop';
import { systemClock, type Clock } from '../ports/clock';

export interface TokenIssuerOptions {
  readonly issuer: string;
  readonly audience: string;
  /** Private signing key. Its public half is what the guard's `accessToken.key` verifies with. */
  readonly key: CryptoKey | KeyObject | JWK | Uint8Array;
  /** Signing algorithm. Defaults to ES256. */
  readonly algorithm?: DpopAlgorithm;
  /** Token lifetime. Short on purpose: default 300 s, at most 3600 s. */
  readonly ttlSeconds?: number;
  /** Key id placed in the token header, to help key rotation. */
  readonly keyId?: string;
}

export interface IssueInput {
  readonly sub: string;
  /** Session id. A random one is generated when omitted. */
  readonly sid?: string;
  /** Thumbprint of the client key the token is bound to (`cnf.jkt`). */
  readonly jkt: string;
}

export interface IssuedToken {
  readonly accessToken: string;
  readonly tokenType: 'DPoP';
  readonly expiresIn: number;
  readonly sid: string;
}

/** Why a login proof was refused. */
export class InvalidLoginProofError extends Error {
  constructor() {
    super('invalid DPoP proof');
    this.name = 'InvalidLoginProofError';
  }
}

/**
 * Issues short-lived access tokens bound to a client key (`cnf.jkt`). Optional:
 * use it when your API signs its own tokens. Authenticating the user is still
 * your job; call this only after the credentials checked out.
 */
export class TokenIssuer {
  private readonly algorithm: DpopAlgorithm;
  private readonly ttlSeconds: number;

  constructor(
    private readonly options: TokenIssuerOptions,
    private readonly clock: Clock = systemClock,
  ) {
    this.algorithm = options.algorithm ?? 'ES256';
    this.ttlSeconds = options.ttlSeconds ?? 300;
    if (!Number.isInteger(this.ttlSeconds) || this.ttlSeconds <= 0 || this.ttlSeconds > 3600) {
      throw new Error('[zero-trust] ttlSeconds must be an integer between 1 and 3600');
    }
  }

  /** Issues a token bound to `jkt`. Use when you already know the client key. */
  async issue(input: IssueInput): Promise<IssuedToken> {
    const sid = input.sid ?? randomUUID();
    const iat = Math.floor(this.clock.now().getTime() / 1000);
    const accessToken = await new SignJWT({ sid, cnf: { jkt: input.jkt } })
      .setProtectedHeader({ alg: this.algorithm, ...(this.options.keyId ? { kid: this.options.keyId } : {}) })
      .setIssuer(this.options.issuer)
      .setAudience(this.options.audience)
      .setSubject(input.sub)
      .setIssuedAt(iat)
      .setExpirationTime(iat + this.ttlSeconds)
      .setJti(randomUUID())
      .sign(this.options.key as never);
    return { accessToken, tokenType: 'DPoP', expiresIn: this.ttlSeconds, sid };
  }

  /**
   * Validates the DPoP proof sent with the login request and issues a token
   * bound to the key inside it. The proof must be for this exact request
   * (`method`, `htu`) and carry no `ath`.
   * @throws InvalidLoginProofError
   */
  async issueForProof(
    proof: string,
    request: {
      readonly method: string;
      /** Expected `htu`: your public origin plus the login path. */
      readonly htu: string;
      readonly sub: string;
      readonly sid?: string;
      readonly iatToleranceSeconds?: number;
      readonly algorithms?: readonly DpopAlgorithm[];
    },
  ): Promise<IssuedToken> {
    const checked = await verifyDpopLoginProof(proof, {
      method: request.method,
      htu: request.htu,
      now: this.clock.now(),
      iatToleranceSeconds: request.iatToleranceSeconds ?? 60,
      algorithms: request.algorithms ?? ['ES256'],
    });
    if (!checked.ok) throw new InvalidLoginProofError();
    return this.issue({ sub: request.sub, sid: request.sid, jkt: checked.jkt });
  }
}
