---
title: El motor de riesgo y la consola
description: Agrega puntaje por comportamiento, bloqueos automáticos, auditoría y la consola de operador.
sidebar:
  order: 4
---

El guard funciona solo. El motor agrega el [puntaje](/zero-trust-guard/es/concepts/trust-score/), los bloqueos automáticos, la [cadena de auditoría](/zero-trust-guard/es/concepts/audit-chain/) y la consola.

## Instalación

```bash
npx @dylantovar/zero-trust-guard-cli@latest deploy
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust up -d --wait
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust exec console node scripts/create-operator.ts ana
```

La consola queda en `http://localhost:3001`.

## Conecta tu app

Toma los dos secretos de `.env.zero-trust`. Tu app y el motor tienen que usar el **mismo Redis**.

```bash
ENGINE_URL=http://localhost:4000
ENGINE_KEY=<ENGINE_KEY>
REDIS_URL=redis://:<REDIS_PASSWORD>@localhost:6379
```

```ts
riskEngine: { url: process.env.ENGINE_URL!, apiKey: process.env.ENGINE_KEY! },
```

El motor puntúa **sesiones**. En modo `full` el id de sesión sale del token. En los otros modos define `sessionId: (req) => ...`, o no se puntúa nada.

## Buenas y malas prácticas

| Haz | No hagas |
| --- | --- |
| Respaldar `.env.zero-trust` en un lugar seguro | Subirlo a git |
| Entrar a la consola por un túnel SSH o un proxy HTTPS con acceso restringido | Publicar la consola abierta: puede levantar bloqueos |
| Mantener privado el puerto del motor | Exponerlo a Internet |

Respaldos, restauración y actualizaciones: [guía de despliegue](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DEPLOY.md) (en inglés).
