import { createHash, randomUUID } from 'node:crypto';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import request from 'supertest';
import { App } from 'supertest/types.js';
import {
  MinTrustScore,
  Public,
  ZeroTrustModule,
  type GuardEventRecord,
  type ZeroTrustMode,
} from '@dylantovar/zero-trust-guard';

const ORIGIN = 'https://api.test';
const ISS = 'https://auth.test';
const AUD = 'demo-api';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';

@Controller()
class ProtectedController {
  @Get('orders/:id') order() { return { ok: true }; }
  @MinTrustScore(70) @Get('transfers') transfer() { return { ok: true }; }
  @Public() @Get('open') open() { return { ok: true }; }
}

interface Client { priv: CryptoKey; jwk: JWK; jkt: string }
async function newClient(): Promise<Client> {
  const kp = await generateKeyPair('ES256', { extractable: true });
  const jwk = await exportJWK(kp.publicKey);
  return { priv: kp.privateKey, jwk, jkt: await calculateJwkThumbprint(jwk) };
}

let issuerKey: CryptoKey;
let redis: Redis;
const issued: string[] = [];

async function token(c: Client, sid: string, over: { aud?: string } = {}) {
  return new SignJWT({ sid, sub: 'user-1', cnf: { jkt: c.jkt } })
    .setProtectedHeader({ alg: 'ES256' })
    .setIssuer(ISS)
    .setAudience(over.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(issuerKey);
}
async function proof(c: Client, tok: string, method: string, path: string, o: { jti?: string } = {}) {
  return new SignJWT({
    jti: o.jti ?? randomUUID(),
    htm: method,
    htu: `${ORIGIN}${path}`,
    iat: Math.floor(Date.now() / 1000),
    ath: createHash('sha256').update(tok).digest('base64url'),
  })
    .setProtectedHeader({ typ: 'dpop+jwt', alg: 'ES256', jwk: c.jwk })
    .sign(c.priv);
}

interface Harness { app: INestApplication<App>; events: GuardEventRecord[]; prefix: string }
async function boot(mode: ZeroTrustMode, rate?: { limit: number }): Promise<Harness> {
  const prefix = `zt-e2e-${randomUUID()}:`;
  const events: GuardEventRecord[] = [];
  const mod = await Test.createTestingModule({
    imports: [
      ZeroTrustModule.forRoot({
        mode,
        redis: { url: REDIS_URL, keyPrefix: prefix },
        publicOrigin: ORIGIN,
        rate,
        eventSink: { emit: (e) => void events.push(e) },
      }),
    ],
    controllers: [ProtectedController],
  }).compile();
  const app = mod.createNestApplication<INestApplication<App>>();
  await app.init();
  issued.push(prefix);
  return { app, events, prefix };
}

/** The SDK trusts one key set; sign with a key whose public half the harness registered. */
async function bootFull(rate?: { limit: number }): Promise<Harness> {
  const prefix = `zt-e2e-${randomUUID()}:`;
  const events: GuardEventRecord[] = [];
  const pair = await generateKeyPair('ES256');
  issuerKey = pair.privateKey;
  const mod = await Test.createTestingModule({
    imports: [
      ZeroTrustModule.forRoot({
        mode: 'full',
        redis: { url: REDIS_URL, keyPrefix: prefix },
        publicOrigin: ORIGIN,
        accessToken: { issuer: ISS, audience: AUD, key: pair.publicKey },
        rate,
        eventSink: { emit: (e) => void events.push(e) },
      }),
    ],
    controllers: [ProtectedController],
  }).compile();
  const app = mod.createNestApplication<INestApplication<App>>();
  await app.init();
  issued.push(prefix);
  return { app, events, prefix };
}

beforeAll(() => {
  redis = new Redis(REDIS_URL);
});
afterAll(async () => {
  for (const p of issued) {
    const keys = await redis.keys(`${p}*`);
    if (keys.length) await redis.del(...keys);
  }
  redis.disconnect();
});

describe('full mode against real Redis', () => {
  let h: Harness;
  let c: Client;
  beforeAll(async () => {
    h = await bootFull();
    c = await newClient();
    await redis.set(`${h.prefix}engine:heartbeat`, '1', 'EX', 300);
  });
  afterAll(() => h.app.close());

  const call = async (path: string, o: { sid?: string; client?: Client; jti?: string } = {}) => {
    const cl = o.client ?? c;
    const tok = await token(c, o.sid ?? 'sid-ok');
    const p = await proof(cl, tok, 'GET', path, { jti: o.jti });
    return { tok, p, req: () => request(h.app.getHttpServer()).get(path).set('Authorization', `DPoP ${tok}`).set('DPoP', p) };
  };

  it('accepts a legitimate request', async () => {
    const { req } = await call('/orders/1');
    await req().expect(200).expect({ ok: true });
  });

  it('rejects a stolen token used without the key (no proof)', async () => {
    const tok = await token(c, 'sid-stolen');
    await request(h.app.getHttpServer()).get('/orders/1').set('Authorization', `DPoP ${tok}`)
      .expect(401).expect({ error: 'unauthorized', reason: 'invalid_dpop' });
  });

  it('rejects a stolen token downgraded to Bearer', async () => {
    const tok = await token(c, 'sid-stolen');
    await request(h.app.getHttpServer()).get('/orders/1').set('Authorization', `Bearer ${tok}`)
      .expect(401).expect({ error: 'unauthorized', reason: 'invalid_token' });
  });

  it('rejects a proof signed with the attacker key (dpop_mismatch) and writes nothing to Redis', async () => {
    const attacker = await newClient();
    const before = await redis.keys(`${h.prefix}*`);
    const { req } = await call('/orders/1', { client: attacker, sid: 'sid-attack' });
    await req().expect(401).expect({ error: 'unauthorized', reason: 'dpop_mismatch' });
    expect((await redis.keys(`${h.prefix}*`)).sort()).toEqual(before.sort());
  });

  it('rejects a replayed proof', async () => {
    const { req } = await call('/orders/1', { sid: 'sid-replay' });
    await req().expect(200);
    await req().expect(401).expect({ error: 'unauthorized', reason: 'replay' });
  });

  it('rejects a proof for another path or method', async () => {
    const tok = await token(c, 'sid-path');
    const p = await proof(c, tok, 'GET', '/orders/2');
    await request(h.app.getHttpServer()).get('/orders/1').set('Authorization', `DPoP ${tok}`).set('DPoP', p).expect(401);
  });

  it('validates htu against the configured origin, whatever the Host header says', async () => {
    const { tok, p } = await call('/orders/1', { sid: 'sid-proxy' });
    await request(h.app.getHttpServer()).get('/orders/1?x=1')
      .set('Host', 'internal.pod:3000').set('X-Forwarded-Host', 'evil.test').set('X-Forwarded-Proto', 'http')
      .set('Authorization', `DPoP ${tok}`).set('DPoP', p).expect(200);
  });

  it('a session with score 50 reads /orders/:id but gets 403 on /transfers', async () => {
    await redis.set(`${h.prefix}score:sid:sid-low`, '50');
    const orders = await call('/orders/1', { sid: 'sid-low' });
    await orders.req().expect(200);
    const transfers = await call('/transfers', { sid: 'sid-low' });
    await transfers.req().expect(403).expect({ error: 'forbidden', reason: 'low_score' });
  });

  it('a missing score counts as 100 while the engine heartbeat is alive', async () => {
    const { req } = await call('/transfers', { sid: 'sid-new' });
    await req().expect(200);
  });

  it('a blocked session gets 403 blocked', async () => {
    await redis.set(`${h.prefix}block:sid:sid-banned`, '1');
    const { req } = await call('/orders/1', { sid: 'sid-banned' });
    await req().expect(403).expect({ error: 'forbidden', reason: 'blocked' });
  });

  it('public routes need no credentials', async () => {
    await request(h.app.getHttpServer()).get('/open').expect(200);
  });

  it('emits an event for accepted and rejected requests', async () => {
    const start = h.events.length;
    const ok = await call('/orders/1', { sid: 'sid-ev' });
    await ok.req().expect(200);
    await request(h.app.getHttpServer()).get('/orders/1').expect(401);
    const [accepted, rejected] = h.events.slice(start);
    expect(accepted).toMatchObject({ decision: 'allow', sid: 'sid-ev', path: '/orders/1', would_reject: false });
    expect(rejected).toMatchObject({ decision: 'reject', reason: 'invalid_token' });
  });
});

describe('rate limit burst (full mode)', () => {
  it('lets exactly `limit` concurrent requests through and answers the rest 429', async () => {
    const h = await bootFull({ limit: 5 });
    const c = await newClient();
    await redis.set(`${h.prefix}engine:heartbeat`, '1', 'EX', 300);
    const reqs = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const tok = await token(c, 'sid-burst');
        const p = await proof(c, tok, 'GET', '/orders/1');
        return request(h.app.getHttpServer()).get('/orders/1').set('Authorization', `DPoP ${tok}`).set('DPoP', p);
      }),
    );
    const statuses = reqs.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    expect(reqs.find((r) => r.status === 429)!.headers['retry-after']).toBe('60');
    expect(reqs.find((r) => r.status === 429)!.body).toEqual({ error: 'too_many_requests', reason: 'rate_limited' });
    await h.app.close();
  });
});

describe('observe mode', () => {
  it('never rejects, and the events mark would_reject', async () => {
    const h = await boot('observe', { limit: 2 });
    await redis.set(`${h.prefix}block:ip:127.0.0.1`, '1');
    await request(h.app.getHttpServer()).get('/orders/1').expect(200);
    await request(h.app.getHttpServer()).get('/transfers').expect(200);
    expect(h.events).toHaveLength(2);
    for (const e of h.events) {
      expect(e).toMatchObject({ decision: 'allow', would_reject: true, would_reject_reason: 'blocked' });
    }
    await h.app.close();
  });
});
