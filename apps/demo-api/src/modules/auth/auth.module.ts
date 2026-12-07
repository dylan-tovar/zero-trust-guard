import { Module } from '@nestjs/common';
import type { LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TokenIssuer } from '@dylantovar/zero-trust-guard/tokens';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Env } from '../../core/config/env.validation.js';
import { PasswordHasher } from '../../core/security/password-hasher.js';
import { ACCESS_TOKEN_KEYS, loadAccessTokenKeys, type AccessTokenKeys } from './access-token-keys.js';
import { AccessTokenGuard } from './access-token.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';
import { UserRepository } from './user.repository.js';

@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: ACCESS_TOKEN_KEYS,
      inject: [ConfigService, WINSTON_MODULE_NEST_PROVIDER],
      useFactory: async (config: ConfigService<Env, true>, logger: LoggerService) => {
        const keys = await loadAccessTokenKeys(
          config.get('ACCESS_TOKEN_PRIVATE_JWK', { infer: true }),
          config.get('NODE_ENV', { infer: true }) !== 'production',
        );
        if (keys.ephemeral) logger.warn('ACCESS_TOKEN_PRIVATE_JWK is empty: using a throwaway signing key, tokens die with this process');
        return keys;
      },
    },
    {
      provide: TokenIssuer,
      inject: [ConfigService, ACCESS_TOKEN_KEYS],
      useFactory: (config: ConfigService<Env, true>, keys: AccessTokenKeys) =>
        new TokenIssuer({
          issuer: config.get('ACCESS_TOKEN_ISSUER', { infer: true }),
          audience: config.get('ACCESS_TOKEN_AUDIENCE', { infer: true }),
          key: keys.privateKey,
          ttlSeconds: config.get('ACCESS_TOKEN_TTL_SECONDS', { infer: true }),
        }),
    },
    PasswordHasher,
    UserRepository,
    RefreshTokenRepository,
    AuthService,
    AccessTokenGuard,
  ],
  exports: [ACCESS_TOKEN_KEYS, AccessTokenGuard],
})
export class AuthModule {}
