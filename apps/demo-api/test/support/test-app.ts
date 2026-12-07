import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DpopClient } from '@dylantovar/zero-trust-guard/client';
import type { AddressInfo } from 'node:net';
import { PasswordHasher } from '../../src/core/security/password-hasher.js';
import { DatabaseService } from '../../src/database/database.service.js';
import { buildSeedData, DEMO_PASSWORD } from '../../src/seed/seed-data.js';
import { Seeder } from '../../src/seed/seeder.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

/** The origin clients sign into `htu`. The server really listens elsewhere; see `newClient`. */
export const ORIGIN = 'https://api.test';
export { DEMO_PASSWORD };

export interface TestApp {
  readonly app: INestApplication;
  readonly db: TestDatabase;
  readonly baseUrl: string;
  /** Prefix of every Redis key this app writes, unique per app so tests never share counters. */
  readonly redisPrefix: string;
  /** A DPoP client whose requests to `ORIGIN` reach this server, as a reverse proxy would deliver them. */
  newClient(): Promise<DpopClient>;
  close(): Promise<void>;
}

/** The real app on a random port, over a throwaway seeded database. Needs Redis and Postgres from compose. */
export async function bootTestApp(options: { mode?: 'observe' | 'rate-limit' | 'full' } = {}): Promise<TestApp> {
  const db = await createTestDatabase();
  await new Seeder(new DatabaseService(db.pool)).run(await buildSeedData(new PasswordHasher()));
  // The modules read the environment when they are imported, so import after setting it.
  process.env.DATABASE_URL = db.url;
  process.env.PUBLIC_ORIGIN = ORIGIN;
  const redisPrefix = `demo-test-${randomUUID()}:`;
  process.env.REDIS_KEY_PREFIX = redisPrefix;
  process.env.ZERO_TRUST_MODE = options.mode ?? 'full';
  // Tests such as the enumeration run send hundreds of requests from one session.
  process.env.RATE_LIMIT_PER_MINUTE = '5000';
  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    app,
    db,
    baseUrl,
    redisPrefix,
    newClient: () => DpopClient.create({ fetch: (input, init) => globalThis.fetch(input.replace(ORIGIN, baseUrl), init) }),
    async close() {
      await app.close();
      await db.drop();
    },
  };
}

export const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
