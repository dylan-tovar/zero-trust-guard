import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InvalidLoginProofError, TokenIssuer } from '@dylantovar/zero-trust-guard/tokens';
import { decodeJwt } from 'jose';
import type { Env } from '../../core/config/env.validation.js';
import { BusinessException } from '../../core/exceptions/business.exception.js';
import { PasswordHasher } from '../../core/security/password-hasher.js';
import type { LoginDto } from './dto/login.dto.js';
import { generateRefreshToken, hashRefreshToken } from './refresh-token.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { UserRepository } from './user.repository.js';

export interface TokenResponse {
  readonly access_token: string;
  readonly token_type: 'DPoP';
  readonly expires_in: number;
  readonly refresh_token: string;
}

const invalidDpop = () => new BusinessException(HttpStatus.UNAUTHORIZED, 'unauthorized', 'invalid_dpop');

@Injectable()
export class AuthService {
  /** Checked when the email is unknown, so "no such user" costs the same time as "wrong password". */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly hasher: PasswordHasher,
    private readonly issuer: TokenIssuer,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Credentials plus a DPoP proof in, a token bound to the proof's key out.
   * Both failures are 401, and neither says which credential was wrong.
   */
  async login(dto: LoginDto, proof: string | undefined): Promise<TokenResponse> {
    // Cheap check first: a request with no proof must not make the server hash a password.
    if (!proof) throw invalidDpop();
    const user = await this.users.findByEmail(dto.email.trim().toLowerCase());
    const stored = user?.passwordHash ?? (await (this.dummyHash ??= this.hasher.hash(randomUUID())));
    const passwordOk = await this.hasher.verify(dto.password, stored);
    if (!user || !passwordOk) throw new BusinessException(HttpStatus.UNAUTHORIZED, 'unauthorized', 'invalid_credentials');
    return this.issueTokens({ userId: user.id, sessionId: randomUUID(), proof, path: '/auth/login' });
  }

  /** Issues the access token for the proof's key and a refresh token bound to the same key. */
  private async issueTokens(input: { userId: string; sessionId: string; proof: string; path: string }): Promise<TokenResponse> {
    const access = await this.issueAccessToken(input);
    const jkt = (decodeJwt(access.accessToken).cnf as { jkt: string }).jkt;
    const refreshToken = generateRefreshToken();
    await this.refreshTokens.create({
      familyId: input.sessionId,
      userId: input.userId,
      tokenHash: hashRefreshToken(refreshToken),
      jkt,
      expiresAt: new Date(Date.now() + this.config.get('REFRESH_TOKEN_TTL_SECONDS', { infer: true }) * 1000),
    });
    return { access_token: access.accessToken, token_type: access.tokenType, expires_in: access.expiresIn, refresh_token: refreshToken };
  }

  private async issueAccessToken(input: { userId: string; sessionId: string; proof: string; path: string }) {
    try {
      return await this.issuer.issueForProof(input.proof, {
        method: 'POST',
        htu: `${this.config.get('PUBLIC_ORIGIN', { infer: true })}${input.path}`,
        sub: input.userId,
        sid: input.sessionId,
      });
    } catch (error) {
      if (error instanceof InvalidLoginProofError) throw invalidDpop();
      throw error;
    }
  }
}
