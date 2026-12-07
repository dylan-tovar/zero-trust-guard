# @dylantovar/zero-trust-guard

A NestJS (Express) guard that checks every request before it reaches your controller: access token, DPoP proof, replay, blocks, rate limits and the session trust score. It answers `401`, `403`, `429` or `503` with a machine-readable reason.

## Install

```bash
npm install @dylantovar/zero-trust-guard
```

Requires Node 20+, `@nestjs/common` and `@nestjs/core` 10, 11 or 12, and a single Redis instance (not Redis Cluster).

## Quick start

Start in `observe`: nothing is rejected, and each event says what *would* have been.

```ts
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';

@Module({
  imports: [
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL! },
    }),
  ],
})
export class AppModule {}
```

The module registers `ZeroTrustGuard` globally. Configuration is validated at boot, so a bad setup fails when the app starts, not on the first request.

## Modes

| Check | `observe` | `rate-limit` | `full` |
| --- | --- | --- | --- |
| IP and session rate limit | records | enforces (429) | enforces |
| IP and session blocks | records | enforces (403) | enforces |
| Access token with `cnf.jkt` and DPoP proof | not required | not required | enforces (401) |
| Anti-replay (`jti`) | no | no | enforces (401) |
| Minimum score per route | records | no | enforces (403) |

"Records" means the request passes and the event carries `would_reject: true` plus `would_reject_reason`. Move up one mode at a time, once the events show the impact.

## Full mode

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL!, keyPrefix: 'myapp:' },
  publicOrigin: 'https://api.example.com',
  sessionId: (req) => req.headers['x-session-id'] as string | undefined,
  accessToken: {
    issuer: 'https://auth.example.com',
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/jwks')), // or a key / JWK
  },
});
```

- Clients send `Authorization: DPoP <access token>` and a `DPoP: <proof>` header. A bound token presented as `Bearer` is rejected.
- The access token must carry `cnf.jkt`. The proof is checked for `typ`, allowed `alg`, signature, `htm`, `htu`, `iat` (±60 s) and `ath`, and its key must match `cnf.jkt`.
- `htu` is built from `publicOrigin` plus the request path (no query or fragment). It is **never** derived from `Host` or `X-Forwarded-*`, so it stays correct behind a proxy. Set `publicOrigin` to the origin your clients sign.
- The session id comes from `sessionId(req)`, or from the token's `sid` claim when the function is absent. Without a session, the quota falls back to the client IP.
- `req.ip` is whatever Express reports. Behind a proxy, configure Express `trust proxy` yourself; the SDK does not read `X-Forwarded-For`.

## Decorators

```ts
@MinTrustScore(70)  // sensitive route: needs a session score >= 70
@Get('transfers') transfer() {}

@Public()           // no credentials needed (still rate limited and blockable by IP)
@Post('login') login() {}
```

| Route | Meaning |
| --- | --- |
| `@MinTrustScore(n)`, n > 0 | Sensitive. Fails closed when state cannot be verified. |
| no decorator | Low risk. |
| `@Public()` | Public. Fails open when Redis is down; the event is flagged `degraded`. |

A missing score counts as 100 only while the risk engine's heartbeat is alive.

## Responses

```json
{ "error": "unauthorized", "reason": "replay" }
```

| Status | Reasons |
| --- | --- |
| 401 | `invalid_token`, `invalid_dpop`, `dpop_mismatch`, `replay` |
| 403 | `blocked`, `low_score` |
| 429 | `rate_limited` (with `Retry-After`) |
| 503 | `redis_unavailable`, `engine_down` |

`onEngineDown: 'fail-open'` lets requests through (flagged `degraded`) when Redis or the engine cannot be verified. The default is `'fail-closed-sensitive'`.

## Options

| Option | Default | Notes |
| --- | --- | --- |
| `mode` | `observe` | `observe`, `rate-limit`, `full` |
| `redis.url` | required | `redis.keyPrefix` shares an existing Redis |
| `publicOrigin` | | required in `full`; bare `http(s)` origin |
| `accessToken` | | required in `full`: `issuer`, `audience`, `key`, optional `algorithms` |
| `sessionId` | token `sid` | `(req) => string \| undefined` |
| `rate` | `limit 100`, `windowSeconds 60` | `ipLimit` (default `limit * 10`) is an in-memory per-IP pre-limit |
| `dpop` | `±60 s`, `jtiTtl 150 s`, `ES256` | the `jti` TTL must cover the whole `iat` window |
| `onEngineDown` | `fail-closed-sensitive` | |
| `eventSink` | logger | receives one record per request; the NDJSON emitter arrives in v0.2 |
| `riskEngine` | | accepted, used from v0.2 |

## Redis keys

All keys carry your `keyPrefix`. The SDK writes `jti:{jkt}:{jti}` and `rate:sid:{sid}` (or `rate:ip:{ip}`). The risk engine writes `block:ip:{ip}`, `block:sid:{sid}`, `score:sid:{sid}` and `engine:heartbeat`. Block and score keys are plain Redis keys: any tool can set them.

## Limits of v0.1

Single Redis instance only (the atomic script touches several keys). Express only. One access-token issuer. Tokens and proofs are never logged.

## Develop

```bash
pnpm --filter @dylantovar/zero-trust-guard test       # unit tests
docker compose up -d redis
pnpm --filter @dylantovar/zero-trust-guard test:int   # Redis integration tests
pnpm --filter demo-api test:e2e                       # end to end through the demo API
```
