---
title: Solución de problemas
description: Síntomas comunes, su causa y cómo resolverlos.
sidebar:
  order: 5
---

| Síntoma | Causa | Solución |
| --- | --- | --- |
| `invalid configuration` al arrancar | Una opción inválida | Sigue el mensaje. `full` necesita `accessToken` y `publicOrigin` |
| `401 invalid_token` | No usa el esquema `DPoP`, HS256, sin `cnf.jkt`, issuer, audience o clave incorrectos, o expirado | Revisa los [requisitos del modo full](/zero-trust-guard/es/guides/full-mode/) |
| `401 invalid_dpop` | La URL firmada difiere de `publicOrigin` más la ruta, o el reloj del cliente se desvía más de 60 s | Compáralas exactamente |
| `401 dpop_mismatch` | La prueba se firmó con otra clave | Conserva la clave usada en el login |
| `401 replay` | Una prueba se envió dos veces, a menudo por un reintento HTTP | Firma en cada intento |
| `429` para muchos usuarios a la vez | Un proxy en el que no confías, así que todos comparten una IP | `trust proxy` en Express, o `trustProxy` en Fastify |
| `403 low_score` o `blocked` | El motor penalizó la sesión o la dirección | Revisa el incidente en la consola |
| `503 engine_down` | No hay heartbeat del motor | Arráncalo, con el mismo Redis y prefijo |
| `503 redis_unavailable` | La app no llega a Redis | Revisa la URL y la contraseña |
| No hay incidentes en la consola | Falta `riskEngine`, clave incorrecta, otro Redis, o falta `sessionId` | Revisa en ese orden |
| `readiness` dice `UNKNOWN` | Menos de 100 requests, o prefijo o Redis equivocados | Envía tráfico o corrige los flags |
| `events` no encuentra nada | `eventStream` está apagado por defecto | Pon `eventStream: {}` y reinicia |
