import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { ZERO_TRUST_OPTIONS, ZeroTrustGuard } from '@dylantovar/zero-trust-guard';
import { AppModule } from './../src/app.module.js';

describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('answers ok with the SDK loaded in observe mode', async () => {
    expect(app.get(ZeroTrustGuard)).toBeInstanceOf(ZeroTrustGuard);
    expect(app.get(ZERO_TRUST_OPTIONS)).toMatchObject({ mode: 'observe' });

    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });
});
