import { DynamicModule, Logger, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ZeroTrustGuard } from './zero-trust.guard';
import { ZERO_TRUST_OPTIONS, type ZeroTrustOptions } from './zero-trust.options';

@Module({})
export class ZeroTrustModule {
  static forRoot(options: ZeroTrustOptions = {}): DynamicModule {
    const resolved: ZeroTrustOptions = { mode: options.mode ?? 'observe' };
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
