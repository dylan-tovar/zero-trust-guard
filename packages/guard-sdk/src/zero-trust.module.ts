import { DynamicModule, Logger, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ZERO_TRUST_OPTIONS, type ZeroTrustOptions } from './config/options';
import { validateOptions } from './config/validate-options';
import { ZeroTrustGuard } from './zero-trust.guard';

@Module({})
export class ZeroTrustModule {
  /** Validates the configuration at boot: a bad setup fails fast instead of at the first request. */
  static forRoot(options: ZeroTrustOptions): DynamicModule {
    const resolved = validateOptions(options);
    new Logger(ZeroTrustModule.name).log(`loaded in ${resolved.mode} mode`);

    return {
      module: ZeroTrustModule,
      providers: [
        { provide: ZERO_TRUST_OPTIONS, useValue: resolved },
        ZeroTrustGuard,
        { provide: APP_GUARD, useExisting: ZeroTrustGuard },
      ],
      exports: [ZERO_TRUST_OPTIONS, ZeroTrustGuard],
    };
  }
}
