---
title: SDK options
description: Every option of ZeroTrustModule, with its default.
sidebar:
  order: 1
---

Options are validated at boot. An invalid one stops the app with `[zero-trust] invalid configuration`.

| Option | Default | Meaning |
| --- | --- | --- |
| `mode` | `observe` | `observe`, `rate-limit` or `full` |
| `redis.url` | required | The guard's Redis |
| `redis.keyPrefix` | `''` | Prepended to every key |
| `publicOrigin` | required in `full` | The origin clients sign. No path or query |
| `accessToken.issuer` | required in `full` | Expected `iss` |
| `accessToken.audience` | required in `full` | Expected `aud` |
| `accessToken.key` | required in `full` | Key, JWK or `createRemoteJWKSet(url)` |
| `accessToken.algorithms` | same as `dpop.algorithms` | Allowed for the access token |
| `riskEngine.url`, `riskEngine.apiKey` | none | Where events are sent. Empty means no engine |
| `sessionId` | none | `(req) => string`. In `full` the token's `sid` wins |
| `onEngineDown` | `fail-closed-sensitive` | Or `fail-open`. See [When things fail](/zero-trust-guard/architecture/when-things-fail/) |
| `rate.limit` | `100` | Requests per session, or per IP without one |
| `rate.windowSeconds` | `60` | Length of the window |
| `rate.ipLimit` | `limit × 10` | In-memory pre-limit per IP |
| `dpop.iatToleranceSeconds` | `60` | Allowed clock difference |
| `dpop.jtiTtlSeconds` | `150` | How long a used proof is remembered. At least twice the tolerance |
| `dpop.algorithms` | `['ES256']` | Any of `ES256`, `ES384`, `ES512`, `EdDSA`, `PS256`, `RS256` |
| `readiness` | `{ retentionHours: 168 }` | Counters for the `readiness` command. `false` turns it off. Maximum 720 |
| `eventStream` | off | `{ maxLen: 10000, includeIdentifiers: false }` keeps recent events in Redis |
| `eventSink` | logger, plus the engine | Your own receiver. Replaces the default |
