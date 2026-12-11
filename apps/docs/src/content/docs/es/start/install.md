---
title: Agrégalo a tu API
description: Instala el guard en modo observe, donde no se rechaza nada.
sidebar:
  order: 3
---

Necesitas Node 20+, NestJS 10, 11 o 12 sobre Express o Fastify, y una instancia de Redis.

## Con el instalador

```bash
npx @dylantovar/zero-trust-guard-cli init --dry-run   # muestra cada cambio, no escribe nada
npx @dylantovar/zero-trust-guard-cli init             # pregunta antes de escribir
docker compose -f docker-compose.zero-trust.yml up -d # Redis
```

El código generado lee `process.env`, así que tu app tiene que cargar `.env` por su cuenta, por ejemplo con `ConfigModule.forRoot()`.

## A mano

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

El guard queda registrado de forma global. No hay nada más que conectar.

## Comprueba que funciona

Envía cualquier request. Recibes la respuesta normal y una línea `[ZeroTrust]` en el log de la app (activa el nivel `debug` en el logger de Nest para verla).

¿Prefieres que lo haga un agente? [Usa un agente de código con IA](/zero-trust-guard/es/start/agent-skill/).

Siguiente: [marca tus rutas](/zero-trust-guard/es/start/mark-your-routes/).
