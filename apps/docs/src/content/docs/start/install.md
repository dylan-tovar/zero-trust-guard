---
title: Add it to your API
description: Install the guard in observe mode, where nothing is rejected.
sidebar:
  order: 3
---

You need Node 20+, NestJS 10, 11 or 12 on Express or Fastify, and one Redis instance.

## With the installer

```bash
npx @dylantovar/zero-trust-guard-cli init --dry-run   # shows every change, writes nothing
npx @dylantovar/zero-trust-guard-cli init             # asks before writing
docker compose -f docker-compose.zero-trust.yml up -d # Redis
```

The generated code reads `process.env`, so your app must load `.env` itself, for example with `ConfigModule.forRoot()`.

## By hand

```bash
npm install @dylantovar/zero-trust-guard
```

```ts
import { Module } from '@nestjs/common';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';

@Module({
  imports: [
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    }),
  ],
})
export class AppModule {}
```

The guard is registered globally. There is nothing else to wire.

## Check it works

Send any request. You get the normal answer, and one `[ZeroTrust]` line in the app log (enable the `debug` level in the Nest logger to see it).

Rather have an agent do it? [Use an AI coding agent](/zero-trust-guard/start/agent-skill/).

Next: [mark your routes](/zero-trust-guard/start/mark-your-routes/).
