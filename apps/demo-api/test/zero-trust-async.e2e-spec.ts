import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ZERO_TRUST_OPTIONS, ZeroTrustModule } from '@dylantovar/zero-trust-guard';

const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';

@Injectable()
class Settings {
  readonly redisUrl = REDIS_URL;
  readonly mode = 'rate-limit' as const;
}

@Module({ providers: [Settings], exports: [Settings] })
class SettingsModule {}

describe('ZeroTrustModule.forRootAsync', () => {
  const apps: Array<{ close(): Promise<void> }> = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });

  it('resolves the options from other providers and applies the same defaults as forRoot', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ZeroTrustModule.forRootAsync({
          imports: [SettingsModule],
          inject: [Settings],
          useFactory: (s: Settings) => ({ mode: s.mode, redis: { url: s.redisUrl } }),
        }),
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    apps.push(app);
    expect(app.get(ZERO_TRUST_OPTIONS)).toMatchObject({ mode: 'rate-limit', onEngineDown: 'fail-closed-sensitive', rate: { limit: 100 } });
  });

  it('refuses an invalid configuration when the application boots', async () => {
    await expect(
      Test.createTestingModule({
        imports: [ZeroTrustModule.forRootAsync({ useFactory: () => ({ mode: 'full', redis: { url: REDIS_URL } }) })],
      }).compile(),
    ).rejects.toThrow(/invalid configuration/);
  });
});
