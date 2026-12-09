import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createRemoteJWKSet } from 'jose';
import { MinTrustScore, ZeroTrustModule } from '@dylantovar/zero-trust-guard';

const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8080';
const REALM = `${KEYCLOAK}/realms/ztg`;
const PORT = Number(process.env.PORT ?? 3100);

@Controller()
class ApiController {
  @Get('products')
  products() {
    return [{ id: 1, name: 'Keyboard' }];
  }

  @MinTrustScore(70)
  @Get('transfers')
  transfers() {
    return { ok: true };
  }
}

@Module({
  controllers: [ApiController],
  imports: [
    ZeroTrustModule.forRoot({
      mode: 'full',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379', keyPrefix: 'kc-example:' },
      publicOrigin: `http://localhost:${PORT}`,
      accessToken: {
        issuer: REALM,
        audience: 'ztg-api',
        key: createRemoteJWKSet(new URL(`${REALM}/protocol/openid-connect/certs`)),
        algorithms: ['RS256'], // Keycloak signs access tokens with RS256 by default
      },
      onEngineDown: 'fail-open', // no risk engine in this example
    }),
  ],
})
class AppModule {}

const app = await NestFactory.create(AppModule);
await app.listen(PORT, '127.0.0.1');
