import { Controller, Get, Headers, INestApplication, Post, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import { generateKeyPair } from 'jose';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { Public, ZeroTrustModule } from '@dylantovar/zero-trust-guard';
import { DpopClient } from '@dylantovar/zero-trust-guard/client';
import { InvalidLoginProofError, TokenIssuer, TokenIssuerModule } from '@dylantovar/zero-trust-guard/tokens';

const ORIGIN = 'https://api.test';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';

@Controller()
class AuthController {
  constructor(private readonly issuer: TokenIssuer) {}

  @Public()
  @Post('auth/login')
  async login(@Headers('dpop') proof: string | undefined) {
    // Authenticating the user is the app's job; here the credentials are assumed valid.
    try {
      const t = await this.issuer.issueForProof(proof ?? '', { method: 'POST', htu: `${ORIGIN}/auth/login`, sub: 'user-1' });
      return { access_token: t.accessToken, token_type: t.tokenType, expires_in: t.expiresIn };
    } catch (e) {
      if (e instanceof InvalidLoginProofError) throw new UnauthorizedException({ error: 'unauthorized', reason: 'invalid_dpop' });
      throw e;
    }
  }

  @Get('me')
  me() {
    return { ok: true };
  }
}

describe('TOK-01: login and a protected route in full mode', () => {
  let app: INestApplication<App>;
  let base: string;
  let redis: Redis;
  const prefix = `zt-e2e-${randomUUID()}:`;
  // The client signs proofs for the public origin; this fetch routes them to the in-process server.
  const viaProxy = (input: string, init?: RequestInit) => globalThis.fetch(input.replace(ORIGIN, base), init);

  beforeAll(async () => {
    redis = new Redis(REDIS_URL);
    await redis.set(`${prefix}engine:heartbeat`, '1', 'EX', 300);
    const keys = await generateKeyPair('ES256');
    const mod = await Test.createTestingModule({
      imports: [
        ZeroTrustModule.forRoot({
          mode: 'full',
          redis: { url: REDIS_URL, keyPrefix: prefix },
          publicOrigin: ORIGIN,
          accessToken: { issuer: 'https://auth.test', audience: 'demo-api', key: keys.publicKey },
        }),
        TokenIssuerModule.forRoot({ issuer: 'https://auth.test', audience: 'demo-api', key: keys.privateKey }),
      ],
      controllers: [AuthController],
    }).compile();
    app = mod.createNestApplication<INestApplication<App>>();
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
  });
  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length) await redis.del(...keys);
    redis.disconnect();
    await app.close();
  });

  async function login(client: DpopClient) {
    const res = await client.fetch(`${ORIGIN}/auth/login`, { method: 'POST' });
    return { res, body: (await res.json()) as { access_token?: string; token_type?: string; expires_in?: number } };
  }

  it('a client logs in with a DPoP proof and calls a protected route', async () => {
    const client = await DpopClient.create({ fetch: viaProxy });
    const { res, body } = await login(client);
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ token_type: 'DPoP', expires_in: 300 });

    client.setAccessToken(body.access_token);
    const me = await client.fetch(`${ORIGIN}/me`);
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ ok: true });
  });

  it('the protected route refuses a request without credentials', async () => {
    await request(app.getHttpServer()).get('/me').expect(401).expect({ error: 'unauthorized', reason: 'invalid_token' });
  });

  it('a stolen token is useless to a client with another key', async () => {
    const victim = await DpopClient.create({ fetch: viaProxy });
    const stolen = (await login(victim)).body.access_token;
    const attacker = await DpopClient.create({ fetch: viaProxy });
    attacker.setAccessToken(stolen);
    const res = await attacker.fetch(`${ORIGIN}/me`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized', reason: 'dpop_mismatch' });
  });

  it('login refuses a missing or invalid proof', async () => {
    await request(app.getHttpServer()).post('/auth/login').expect(401).expect({ error: 'unauthorized', reason: 'invalid_dpop' });
    const client = await DpopClient.create({ fetch: viaProxy });
    const proofForOtherPath = await client.createProof('POST', `${ORIGIN}/elsewhere`);
    await request(app.getHttpServer()).post('/auth/login').set('DPoP', proofForOtherPath).expect(401);
  });
});
