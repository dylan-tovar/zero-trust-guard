# @dylantovar/zero-trust-guard

A NestJS guard, for Express and Fastify, that checks every request before it reaches your controller: access token, DPoP proof, replay, blocks, rate limits and the session trust score. It answers `401`, `403`, `429` or `503` with a machine-readable reason.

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

When the options depend on other providers (a `ConfigService`, a key loaded at boot), use `forRootAsync`. It validates the same way, when the application starts:

```ts
ZeroTrustModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({ mode: 'observe', redis: { url: config.getOrThrow('REDIS_URL') } }),
});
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
| Redis unreachable, non-public route | records | rejects (503) | rejects (503) |

"Records" means the request passes and the event carries `would_reject: true` plus `would_reject_reason`. Move up one mode at a time, once the events show the impact: `npx @dylantovar/zero-trust-guard-cli readiness` reads the counters the SDK keeps in Redis and says whether the next step is safe (see [Readiness counters](#readiness-counters)).

## Full mode

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL!, keyPrefix: 'myapp:' },
  publicOrigin: 'https://api.example.com',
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
- In `full` mode the session id is the token's verified `sid` claim; `sessionId(req)` is only a fallback for tokens without one. Never read it from unverified input such as a header, cookie or body: a client could rotate it to dodge blocks and scoring. Without a session, the quota falls back to the client IP.
- `req.ip` is whatever your HTTP server reports; the SDK does not read `X-Forwarded-For`. Behind a proxy, configure it yourself: `app.set('trust proxy', ...)` on Express, or `new FastifyAdapter({ trustProxy: '<your proxy IP or CIDR>' })` on Fastify. Trust only your proxy, or clients can choose their own IP.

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
| no decorator | Low risk. Does not need a score, but also fails closed when Redis is down. |
| `@Public()` | Public. Fails open when Redis is down; the event is flagged `degraded`. |

With `onEngineDown: 'fail-open'`, requests pass during an outage and the event is flagged `degraded`. A missing score counts as 100 only while the risk engine's heartbeat is alive.

## Optional: token issuer and client

Two optional entry points, so you can use `full` mode without writing the DPoP plumbing. Neither is loaded unless you import it.

**Server: `@dylantovar/zero-trust-guard/tokens`.** Issues short-lived tokens (default 300 s, at most 3600 s) bound to the client's key (`cnf.jkt`). You authenticate the user; the issuer validates the DPoP proof sent with the login request and binds the token to the key inside it.

```ts
TokenIssuerModule.forRoot({ issuer, audience, key: privateKey }); // next to ZeroTrustModule

@Public() @Post('auth/login')
async login(@Headers('dpop') proof: string) {
  // ...check the credentials first...
  const t = await this.issuer.issueForProof(proof, { method: 'POST', htu: `${origin}/auth/login`, sub: user.id });
  return { access_token: t.accessToken, token_type: t.tokenType, expires_in: t.expiresIn };
}
```

A login proof must not carry `ath`. It is not checked for replay (a replayed login proof only yields a token bound to the original client's key, which the attacker does not hold).

**Client: `@dylantovar/zero-trust-guard/client`.** Holds a non-extractable key pair, signs a fresh proof per request and adds the headers. It runs in Node and in browsers (a secure context: HTTPS or `localhost`).

`DpopClient.create()` keeps the key in memory only. In a browser, use `DpopClient.persistent({ name: 'my-app' })` to keep it in IndexedDB across reloads, and `DpopClient.forget({ name: 'my-app' })` on logout. The key cannot be exported, but script injected into your page (XSS) can still sign with it. The access token is not stored for you.

```ts
const client = await DpopClient.create();
const { access_token } = await (await client.fetch(`${origin}/auth/login`, { method: 'POST' })).json();
client.setAccessToken(access_token);
await client.fetch(`${origin}/orders/1`);
```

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
| `sessionId` | token `sid` | `(req) => string \| undefined`; verified input only. In `full`, the token `sid` wins |
| `rate` | `limit 100`, `windowSeconds 60` | `ipLimit` (default `limit * 10`) is an in-memory per-IP pre-limit |
| `dpop` | `±60 s`, `jtiTtl 150 s`, `ES256` | the `jti` TTL must cover the whole `iat` window |
| `onEngineDown` | `fail-closed-sensitive` | |
| `eventStream` | off | `false`, or `{ maxLen, includeIdentifiers }`. Keeps the last events in a capped Redis Stream for `guard-cli events`; see below |
| `readiness` | on, 168 h | `false`, or `{ retentionHours }` (1 to 720). Counters for `guard-cli readiness`; see below |
| `eventSink` | logger, plus the engine when `riskEngine` is set | receives one record per request; a custom sink replaces both |
| `riskEngine` | | `{ url, apiKey }` of the risk engine: events are sent to `<url>/v1/events`. Empty values mean "no engine" |

## Events for the risk engine

With `riskEngine: { url, apiKey }` the SDK sends one event per request, accepted or rejected, as NDJSON to the risk engine. Sending never waits on the engine and never fails a request: events are queued, sent in batches every second, and kept in a bounded buffer (1000 events) while the engine is slow or away. If it overflows, the oldest events are dropped and counted, and the SDK logs how many were lost at most once a minute.

```ts
const sink = app.get(ZERO_TRUST_EVENT_SINK) as FanOutEventSink;
sink.engine?.stats(); // { sent, dropped, failedBatches, buffered }
```

An event carries the session, the IP, the user agent, the method, the route template and real path (never the query string), the status the client received (including a status your own handler chose), the SDK's reason code and the time taken. It never carries tokens, DPoP proofs or passwords. On Express the event goes out when the response closes; elsewhere it goes out at once, without `status` and `latencyMs`.

The engine keys its state by session id and accepts `A-Z a-z 0-9 _ . -` (up to 128 characters). A session id with other characters is sent without a session, with a warning.

## Redis keys

All keys carry your `keyPrefix`. The SDK writes `jti:{jkt}:{jti}` and `rate:sid:{sid}` (or `rate:ip:{ip}`). The risk engine writes `block:ip:{ip}`, `block:sid:{sid}`, `score:sid:{sid}`, `restrict:sub:{sub}` and `engine:heartbeat`. Block, score and restriction keys are plain Redis keys: any tool can set them.

**Repeat offenders.** In `full` mode each event carries the token's `sub`. When the engine sees several sessions of one user blocked, it writes `restrict:sub:{sub}`, a cap on that user's score: a new login cannot start over at 100. Sensitive routes that ask for more than the cap answer `low_score`; the rest keep working. This holds with the engine down too, even with `fail-open`. The key expires on its own. A `sub` longer than 256 characters or with control characters is not sent, and the SDK warns once.

## Limits

Single Redis instance only (the atomic script touches several keys). Express and Fastify (Fastify from 0.3.0). One access-token issuer. The token issuer does not rotate or publish keys (JWKS) for you. Tokens and proofs are never logged.

## Develop

```bash
pnpm --filter @dylantovar/zero-trust-guard test       # unit tests
docker compose up -d redis
pnpm --filter @dylantovar/zero-trust-guard test:int   # Redis integration tests
pnpm --filter demo-api test:e2e                       # end to end through the demo API
```

## Readiness counters

By default the guard keeps a few counters in its own Redis, one hash per UTC hour (`<keyPrefix>readiness:YYYYMMDDHH`, expiring after `retentionHours`): requests per route, what the current mode let through but a stricter mode would reject (by reason), what it rejected, and the `Authorization` scheme used (`dpop`, `bearer`, `none`, `other`). They hold no tokens, session ids, IPs or query strings, and routes are bounded: ids collapse to `:id` and past 200 distinct routes the rest count as `OTHER`.

They are added in memory and written in one pipeline every few seconds, never on the request path. If Redis fails, that interval's counts are dropped and requests are not affected. They are written whatever `eventSink` you set. Turn them off with `readiness: false`.

Read them with `npx @dylantovar/zero-trust-guard-cli readiness`.

## Event stream

The counters say how many requests a stricter mode would reject. To see *which* ones, turn on the stream: `eventStream: {}` keeps the last events in a Redis Stream (`<keyPrefix>events`) in the guard's own Redis.

- **Capped.** `maxLen` (default 10000) is approximate: Redis trims the oldest entries past it, so memory never grows with traffic.
- **No identifiers.** `ip`, `sid`, `sub`, `userAgent` and `jkt` are left out unless you set `includeIdentifiers: true`. Tokens, proofs and query strings never reach any sink.
- **Off the request path.** Events are buffered in memory and written in one pipeline every couple of seconds. If Redis fails, or the buffer (5000 events) fills, events are dropped and requests are not affected. It is a window onto recent traffic, not an audit log.
- **Off by default**, and written whatever `eventSink` you set.

Read it with `npx @dylantovar/zero-trust-guard-cli events --would-reject --since 6h`.
