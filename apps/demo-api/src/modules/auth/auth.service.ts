import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvalidLoginProofError, TokenIssuer, type IssuedToken } from '@dylantovar/zero-trust-guard/tokens';
import { decodeJwt } from 'jose';
import type { Env } from '../../core/config/env.validation.js';
import { BusinessException } from '../../core/exceptions/business.exception.js';
import { PasswordHasher } from '../../core/security/password-hasher.js';
import { DatabaseService, type Queryable } from '../../database/database.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RefreshDto } from './dto/refresh.dto.js';
import { generateRefreshToken, hashRefreshToken } from './refresh-token.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { UserRepository } from './user.repository.js';

export interface TokenResponse {
  readonly access_token: string;
  readonly token_type: 'DPoP';
  readonly expires_in: number;
  readonly refresh_token: string;
}

type RotationOutcome = { readonly kind: 'rotated'; readonly tokens: TokenResponse } | { readonly kind: 'reuse' };

const unauthorized = (reason: string) => new BusinessException(HttpStatus.UNAUTHORIZED, 'unauthorized', reason);

@Injectable()
export class AuthService implements OnModuleInit {
  /** Checked when the email is unknown, so "no such user" costs the same time as "wrong password". */
  private dummyHash!: Promise<string>;

  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly hasher: PasswordHasher,
    private readonly issuer: TokenIssuer,
    private readonly db: DatabaseService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Built at boot, so the first unknown-email login is not slower than the rest. */
  onModuleInit(): void {
    this.dummyHash = this.hasher.hash(randomUUID());
  }

  /**
   * Credentials plus a DPoP proof in, a token bound to the proof's key out.
   * Both failures are 401, and neither says which credential was wrong.
   */
  async login(dto: LoginDto, proof: string | undefined): Promise<TokenResponse> {
    // Cheap check first: a request with no proof must not make the server hash a password.
    if (!proof) throw unauthorized('invalid_dpop');
    const user = await this.users.findByEmail(dto.email.trim().toLowerCase());
    const stored = user?.passwordHash ?? (await this.dummyHash);
    const passwordOk = await this.hasher.verify(dto.password, stored);
    if (!user || !passwordOk) throw unauthorized('invalid_credentials');

    const sessionId = randomUUID();
    const { access, jkt } = await this.mintAccessToken(proof, '/auth/login', user.id, sessionId);
    const refreshToken = await this.storeRefreshToken({ familyId: sessionId, userId: user.id, jkt });
    return this.response(access, refreshToken);
  }

  /**
   * Trades a refresh token for a new pair. The old token dies on use, the new
   * one stays bound to the same key. Presenting a token that was already used
   * means two parties hold it, so the whole session is revoked.
   */
  async refresh(dto: RefreshDto, proof: string | undefined): Promise<TokenResponse> {
    if (!proof) throw unauthorized('invalid_dpop');
    // The revocation must commit, so a reuse is returned as a value and thrown after the transaction.
    const outcome = await this.db.transaction((tx) => this.rotate(hashRefreshToken(dto.refresh_token), proof, tx));
    if (outcome.kind === 'reuse') throw unauthorized('refresh_reuse');
    return outcome.tokens;
  }

  private async rotate(tokenHash: string, proof: string, tx: Queryable): Promise<RotationOutcome> {
    const found = await this.refreshTokens.findByHash(tokenHash, tx);
    if (!found) throw unauthorized('invalid_refresh');
    // Every step on one session is serialized from here, then the row is read again under the lock.
    await this.refreshTokens.lockFamily(found.familyId, tx);
    const current = await this.refreshTokens.findForUpdate(tokenHash, tx);
    if (!current) throw unauthorized('invalid_refresh');

    const { access, jkt } = await this.mintAccessToken(proof, '/auth/refresh', current.userId, current.familyId);
    // A refresh token is useless without the key it is bound to, used or not. Whoever lacks the key
    // changes nothing: no token is consumed and no session is revoked, so a leaked old token cannot kill a session.
    if (jkt !== current.jkt) throw unauthorized('dpop_mismatch');

    if (current.usedAt) {
      // Same key, second use: two parties hold this token, so the whole session ends.
      await this.refreshTokens.revokeFamily(current.familyId, tx);
      return { kind: 'reuse' };
    }
    if (current.revokedAt || current.expiresAt.getTime() <= Date.now()) throw unauthorized('invalid_refresh');

    await this.refreshTokens.markUsed(current.id, tx);
    const refreshToken = await this.storeRefreshToken({ familyId: current.familyId, userId: current.userId, jkt }, tx);
    return { kind: 'rotated', tokens: this.response(access, refreshToken) };
  }

  /** Validates the proof for this exact request and issues an access token bound to its key. */
  private async mintAccessToken(proof: string, path: string, userId: string, sessionId: string) {
    let access: IssuedToken;
    try {
      access = await this.issuer.issueForProof(proof, {
        method: 'POST',
        htu: `${this.config.get('PUBLIC_ORIGIN', { infer: true })}${path}`,
        sub: userId,
        sid: sessionId,
      });
    } catch (error) {
      if (error instanceof InvalidLoginProofError) throw unauthorized('invalid_dpop');
      throw error;
    }
    // Read back from the token we just signed: no second source for the thumbprint.
    return { access, jkt: (decodeJwt(access.accessToken).cnf as { jkt: string }).jkt };
  }

  private async storeRefreshToken(input: { familyId: string; userId: string; jkt: string }, tx?: Queryable): Promise<string> {
    const refreshToken = generateRefreshToken();
    await this.refreshTokens.create(
      {
        ...input,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + this.config.get('REFRESH_TOKEN_TTL_SECONDS', { infer: true }) * 1000),
      },
      tx,
    );
    return refreshToken;
  }

  private response(access: IssuedToken, refreshToken: string): TokenResponse {
    return { access_token: access.accessToken, token_type: access.tokenType, expires_in: access.expiresIn, refresh_token: refreshToken };
  }
}
