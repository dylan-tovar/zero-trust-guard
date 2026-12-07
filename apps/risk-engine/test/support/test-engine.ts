import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import type { PolicyContent } from '../../src/domain/policy.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

export const ENGINE_KEY = 'test-engine-key-0123456789abcdef';
export const CONSOLE_KEY = 'test-console-key-fedcba9876543210';

export interface TestEngine {
  readonly app: INestApplication;
  readonly db: TestDatabase;
  /** A plain Redis client to look at what the engine wrote. */
  readonly redis: Redis;
  readonly redisPrefix: string;
  readonly baseUrl: string;
  readonly anchorFile: string;
  /** Pass `appClosed` when the test already closed the app to look at what a shutdown leaves behind. */
  close(options?: { appClosed?: boolean }): Promise<void>;
}

/** The real engine on a random port, over a throwaway database and a unique Redis prefix. Needs compose Redis and Postgres. */
export async function bootTestEngine(env: Record<string, string> = {}, firstPolicy?: PolicyContent): Promise<TestEngine> {
  const db = await createTestDatabase();
  // Stored before the engine boots, so it is version 1 in place of the defaults.
  if (firstPolicy) {
    await db.pool.query('INSERT INTO engine.policies (rules, thresholds, allowlist, author) VALUES ($1, $2, $3, $4)', [
      JSON.stringify(firstPolicy.rules),
      JSON.stringify(firstPolicy.thresholds),
      JSON.stringify(firstPolicy.allowlist),
      'system',
    ]);
  }
  const dir = await mkdtemp(join(tmpdir(), 'ztg-engine-'));
  const redisPrefix = `engine-test-${randomUUID()}:`;
  const anchorFile = join(dir, 'anchor.ndjson');
  const settings: Record<string, string> = {
    NODE_ENV: 'test',
    DATABASE_URL: db.url,
    REDIS_KEY_PREFIX: redisPrefix,
    ENGINE_KEY,
    CONSOLE_KEY,
    AUDIT_ANCHOR_FILE: anchorFile,
    ...env,
  };
  // The config module reads the environment when the app boots.
  const previous = Object.fromEntries(Object.keys(settings).map((k) => [k, process.env[k]]));
  Object.assign(process.env, settings);
  const { buildAppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [buildAppModule()] }).compile();
  const app = moduleRef.createNestApplication();
  await app.listen(0, '127.0.0.1');
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  return {
    app,
    db,
    redis,
    redisPrefix,
    anchorFile,
    baseUrl: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`,
    async close(options = {}) {
      if (!options.appClosed) await app.close();
      const keys = await redis.keys(`${redisPrefix}*`);
      if (keys.length > 0) await redis.del(...keys);
      redis.disconnect();
      await db.drop();
      await rm(dir, { recursive: true, force: true });
      for (const [k, v] of Object.entries(previous)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    },
  };
}
