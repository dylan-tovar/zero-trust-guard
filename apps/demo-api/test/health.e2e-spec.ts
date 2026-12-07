import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { ZERO_TRUST_OPTIONS, ZeroTrustGuard } from '@dylantovar/zero-trust-guard';
import { createTestDatabase, type TestDatabase } from './support/test-database.js';

describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
    // The module reads the environment when it is imported, so import it after the database exists.
    process.env.DATABASE_URL = db.url;
    const { AppModule } = await import('./../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('answers ok with the SDK loaded in observe mode', async () => {
    expect(app.get(ZeroTrustGuard)).toBeInstanceOf(ZeroTrustGuard);
    expect(app.get(ZERO_TRUST_OPTIONS)).toMatchObject({ mode: 'observe' });

    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('echoes a correlation id on every response', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers errors with the shared { error, reason } shape', async () => {
    await request(app.getHttpServer()).get('/nope').expect(404).expect({ error: 'not_found', reason: 'not_found' });
  });
});
