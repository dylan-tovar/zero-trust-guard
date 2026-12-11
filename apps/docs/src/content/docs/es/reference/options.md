---
title: Opciones del SDK
description: Todas las opciones de ZeroTrustModule, con su valor por defecto.
sidebar:
  order: 1
---

Las opciones se validan al arrancar. Una inválida detiene la app con `[zero-trust] invalid configuration`.

| Opción | Por defecto | Significado |
| --- | --- | --- |
| `mode` | `observe` | `observe`, `rate-limit` o `full` |
| `redis.url` | obligatoria | El Redis del guard |
| `redis.keyPrefix` | `''` | Se antepone a cada clave |
| `publicOrigin` | obligatoria en `full` | El origen que firman los clientes. Sin ruta ni query |
| `accessToken.issuer` | obligatoria en `full` | `iss` esperado |
| `accessToken.audience` | obligatoria en `full` | `aud` esperado |
| `accessToken.key` | obligatoria en `full` | Clave, JWK o `createRemoteJWKSet(url)` |
| `accessToken.algorithms` | los de `dpop.algorithms` | Permitidos para el access token |
| `riskEngine.url`, `riskEngine.apiKey` | ninguno | A dónde se envían los eventos. Vacío significa sin motor |
| `sessionId` | ninguno | `(req) => string`. En `full` gana el `sid` del token |
| `onEngineDown` | `fail-closed-sensitive` | O `fail-open`. Ver [Cuando algo falla](/zero-trust-guard/es/architecture/when-things-fail/) |
| `rate.limit` | `100` | Requests por sesión, o por IP si no hay sesión |
| `rate.windowSeconds` | `60` | Duración de la ventana |
| `rate.ipLimit` | `limit × 10` | Pre-límite por IP en memoria |
| `dpop.iatToleranceSeconds` | `60` | Diferencia de reloj permitida |
| `dpop.jtiTtlSeconds` | `150` | Cuánto se recuerda una prueba usada. Al menos el doble de la tolerancia |
| `dpop.algorithms` | `['ES256']` | Cualquiera de `ES256`, `ES384`, `ES512`, `EdDSA`, `PS256`, `RS256` |
| `readiness` | `{ retentionHours: 168 }` | Contadores para el comando `readiness`. `false` lo apaga. Máximo 720 |
| `eventStream` | apagado | `{ maxLen: 10000, includeIdentifiers: false }` guarda los eventos recientes en Redis |
| `eventSink` | el logger, más el motor | Tu propio receptor. Reemplaza al de por defecto |
