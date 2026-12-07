import { DynamicModule, Module } from '@nestjs/common';
import { TokenIssuer, type TokenIssuerOptions } from './token-issuer';

@Module({})
export class TokenIssuerModule {
  /** Makes `TokenIssuer` injectable. Import it next to `ZeroTrustModule`. */
  static forRoot(options: TokenIssuerOptions): DynamicModule {
    return {
      module: TokenIssuerModule,
      providers: [{ provide: TokenIssuer, useValue: new TokenIssuer(options) }],
      exports: [TokenIssuer],
    };
  }
}
