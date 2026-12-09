import 'reflect-metadata';
import { Controller, Get, Module, NotFoundException, Param, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { calculateJwkThumbprint, decodeProtectedHeader, generateKeyPair } from 'jose';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DpopClient } from './client';
import type { ZeroTrustOptions } from './config/options';
import type { GuardEventRecord } from './ports/event-sink';
import { TokenIssuer } from './tokens/token-issuer';
import { ZeroTrustModule } from './zero-trust.module';

/** The same app on both HTTP servers Nest ships: whatever the guard does on one, it must do on the other. */
const ADAPTERS = [
  ['Express', () => new ExpressAdapter()],
  ['Fastify', () => new FastifyAdapter()],
] as const;

const ORIGIN = 'http://api.test';

@Controller('orders')
class OrdersController {
  @Get(':id')
  one(@Param('id') id: string) {
    if (id === 'missing') throw new NotFoundException();
    return { id };
  }
}

async function boot(adapter: (typeof ADAPTERS)[number][1], options: Partial<ZeroTrustOptions>) {
  const events: GuardEventRecord[] = [];
  @Module({
    imports: [
      ZeroTrustModule.forRoot({
        redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379', keyPrefix: `http-adapters-${randomUUID()}:` },
        eventSink: { emit: (event) => void events.push(event) },
        readiness: false,
        ...options,
      }),
    ],
    controllers: [OrdersController],
  })
  class ApiModule {}
  const app: INestApplication = await NestFactory.create(ApiModule, adapter(), { logger: false });
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return { app, url, events };
}

describe.each(ADAPTERS)('on %s', (_name, adapter) => {
  describe('rate-limit mode', () => {
    let api: Awaited<ReturnType<typeof boot>>;
    beforeAll(async () => {
      api = await boot(adapter, { mode: 'rate-limit', rate: { limit: 3, windowSeconds: 60, ipLimit: 1000 }, sessionId: (req) => req.headers['x-sid'] as string | undefined });
    });
    afterAll(() => api.app.close());
    beforeEach(() => void (api.events.length = 0));

    const get = (path: string, sid: string) => fetch(`${api.url}${path}`, { headers: { 'x-sid': sid, 'user-agent': 'parity-test' } });

    it('answers 429 with Retry-After once the limit is passed', async () => {
      for (let i = 0; i < 3; i++) expect((await get('/orders/1', 'limited')).status).toBe(200);
      const refused = await get('/orders/1', 'limited');
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBe('60');
      expect(await refused.json()).toMatchObject({ reason: 'rate_limited' });
    });

    it('reports the status the handler chose, the latency and the route template', async () => {
      expect((await get('/orders/missing?token=secret', 'reporting')).status).toBe(404);
      await vi.waitFor(() => expect(api.events).toHaveLength(1));
      expect(api.events[0]).toMatchObject({ method: 'GET', path: '/orders/missing', route: '/orders/:id', status: 404, decision: 'allow', sid: 'reporting', userAgent: 'parity-test' });
      expect(api.events[0]!.latencyMs).toBeGreaterThanOrEqual(0);
      expect(api.events[0]!.ip).toBe('127.0.0.1');
    });
  });

  describe('full mode', () => {
    let api: Awaited<ReturnType<typeof boot>>;
    let client: DpopClient;
    let token: string;
    beforeAll(async () => {
      const { publicKey, privateKey } = await generateKeyPair('ES256');
      api = await boot(adapter, { mode: 'full', publicOrigin: ORIGIN, onEngineDown: 'fail-open', accessToken: { issuer: 'https://auth.test', audience: 'api', key: publicKey } });
      client = await DpopClient.create();
      const probe = await client.createProof('GET', `${ORIGIN}/`);
      const jkt = await calculateJwkThumbprint(decodeProtectedHeader(probe).jwk!);
      token = (await new TokenIssuer({ issuer: 'https://auth.test', audience: 'api', key: privateKey }).issue({ sub: 'user-1', jkt })).accessToken;
    });
    afterAll(() => api.app.close());

    const signed = async (path: string) => ({ authorization: `DPoP ${token}`, dpop: await client.createProof('GET', `${ORIGIN}${path}`, token) });

    it('refuses a request without a token, and the same token sent as Bearer', async () => {
      expect((await fetch(`${api.url}/orders/1`)).status).toBe(401);
      expect((await fetch(`${api.url}/orders/1`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    });

    it('lets a signed request through once, and refuses its replay', async () => {
      const headers = await signed('/orders/1');
      expect((await fetch(`${api.url}/orders/1`, { headers })).status).toBe(200);
      const replay = await fetch(`${api.url}/orders/1`, { headers });
      expect(replay.status).toBe(401);
      expect(await replay.json()).toMatchObject({ reason: 'replay' });
    });

    it('accepts a proof for a URL with a query string', async () => {
      expect((await fetch(`${api.url}/orders/1?page=2`, { headers: await signed('/orders/1') })).status).toBe(200);
    });
  });
});
