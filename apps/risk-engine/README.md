# risk-engine

The analyst behind `@dylantovar/zero-trust-guard`. It works in the background, never on the request path: it ingests the SDK's events, scores each session from 0 to 100, blocks and revokes the critical ones, keeps an audit trail that cannot be rewritten silently, and sends a signed webhook when it blocks.

## Shared addresses

An office, a university or a mobile network puts many users behind one IP. The engine blocks an address only when `ipBlockSessions` different users from it (3) were blocked within `ipBlockWindowSeconds` **and** they are at least `ipBlockMinShare` percent (50) of the users seen there, or when `ipBlockMaxAccounts` of them (20) were blocked whatever the share. A session without a user counts as one. A policy stored before this existed keeps the old rule (`ipBlockMinShare: 0`).

## Repeat offenders

A blocked session can simply log in again, so the engine also remembers the user (`sub`, sent by the SDK in `full` mode). When `userBlockSessions` of their sessions (3) are blocked within `userBlockWindowSeconds` (24 h), it writes `restrict:sub:{sub}`: their sessions cannot score above `userRestrictedScore` (50) for `userRestrictedSeconds` (24 h). The account is restricted, not blocked, so a stolen password cannot lock its owner out. A policy stored before this existed keeps it off (`userBlockSessions: 0`) until an operator turns it on. Publishing a policy through the API requires every threshold, these included.

A sign-in has no session. When the SDK marks it (`@LoginRoute()`), the engine counts the different accounts that fail from one address: `loginSprayAccounts` (10) within `loginSprayWindowSeconds` (60 s) blocks the address for `ipBlockSeconds`, with the reason `login_spraying`. It blocks addresses, never accounts, and a policy stored before it existed starts with it off. The reverse shape, `loginStuffingIps` (10) different addresses failing on one account within `loginStuffingWindowSeconds` (60 s), is only reported: a `login_stuffing` record in the audit log, with no incident and no webhook.

A restriction expires on its own, or an operator lifts it from the console (**Active blocks**) or with `DELETE /internal/blocks/user/{sub}`. Lifting it also forgets the blocked sessions counted so far.

## How it scores

Every session starts at 100 and loses points through eight rules. Each rule fires at most once per session and window, so one burst costs its points once. The values below are the default policy, calibrated with `purple-bench` ([results](../../docs/bench/README.md)); they live in PostgreSQL (`engine.policies`, append-only, versioned). Defaults apply to a new database: a policy already stored keeps its values, and loads a newer rule switched off until an operator publishes it.

| Rule | Signal | Points | Fires when (per window) |
| --- | --- | --- | --- |
| `replay` | The SDK rejected a reused proof (`reason: replay`) | −50 | 1 event, 60 s |
| `enumeration` | 403 or 404 on different resources | −60 | 8 distinct paths, 60 s |
| `repeatedFailures` | A run of 4xx answers with no success in between. A 408 or 499 (the client gave up) counts as neither | −25 | 8 in a row, 60 s |
| `networkChange` | The session's IP or user agent changed | −10 | 1 change, 300 s |
| `rateAbuse` | The SDK keeps answering 429 to the session | −65 | 10 answers, 60 s |
| `privilegeProbing` | The application answers 403 on different resources of routes marked sensitive (`@MinTrustScore`). A refusal the SDK made, such as a low score, does not count | −40 | 3 distinct paths, 60 s |
| `resourceWalk` | 2xx on different resources of one route template (`/orders/:id`). Observes only by default | 0 | 30 distinct paths, 60 s |
| `accountEnumeration` | 403 or 404 on different resources, added up over all sessions of one user. Only sessions with at least 3 of their own lose points, on their next refused request | −85 | 12 distinct paths, 60 s |

- **Score for the SDK.** The engine writes `score:sid:{sid}` (TTL renewed while the session is active). A session with no key is at 100, as long as `engine:heartbeat` is alive. Each route asks for its own minimum, so a session at 50 can read but not transfer.
- **Block.** Below `blockBelow` (20) the engine writes `block:sid:{sid}` (lasting the refresh token's lifetime) and marks the session revoked in PostgreSQL. The SDK sees it on the next request. A revoked session never recovers, not even by a direct database update.
- **IP block.** Only when several different users from one address were blocked within an hour, so one user cannot take down everyone behind the same NAT. See [Shared addresses](#shared-addresses).
- **Recovery.** Without new signals a session gets back 5 points every minute, up to 100.
- **Allowlist.** Events from `allowlist.ips` are counted, never scored.
- **Events without a session** are counted at ingest and never scored.

Events are validated line by line, repeated `eventId`s are dropped, and events wait in a bounded in-memory queue (sharded by session, so one session's events stay in order). If the queue is full the whole batch is refused with `503` and counted as `dropped`. The queue is deliberately not durable: the SDK's emitter is best effort and counts what it loses.

## API

All endpoints except `/health` need `Authorization: Bearer <ENGINE_KEY>`.

| Endpoint | |
| --- | --- |
| `POST /v1/events` | NDJSON batch (`application/x-ndjson`), one event per line. `202` with `{ received, accepted, invalid, errors }`; `413` over `INGEST_MAX_BODY_BYTES`; `415` for another content type; `503` when overloaded. |
| `GET /v1/stats` | Cumulative counters: `received`, `invalid`, `duplicates`, `dropped`, `processed`, `failed`. |
| `GET /health` | `200` only while Redis and PostgreSQL answer. No key needed. |

## Internal API

The console's API (ENG-01). It has its own key, `CONSOLE_KEY`, different from the SDK's: a leaked `ENGINE_KEY` must not be able to lift blocks or change policies. Send `Authorization: Bearer <CONSOLE_KEY>`; without `CONSOLE_KEY` set, or with any other key (the SDK's included), every call answers `401`. It is meant for the private network only: keep it off the Internet (deployment).

Every write carries `operator` (1-64 characters) and `reason` (1-500) in its JSON body, or it answers `400`. Each one adds a record to the audit log (`actor: operator:<name>`) in the same transaction as the change. Lists page newest first with `limit` and `before`, and answer `nextBefore` while there is more.

| Endpoint | |
| --- | --- |
| `GET /internal/incidents`, `/internal/incidents/:id` | Incidents with the rules that took points. Filters: `sid`, `ip`, `action`, `from`, `to`. |
| `GET /internal/blocks` | Blocks and account restrictions in force (`kind=session`, `ip` or `user`), with source (`engine` or `manual`), reason, expiry and incident. |
| `POST /internal/blocks` | Manual block: `kind`, `value`, optional `ttlSeconds` (60 s to 30 days). `409` if already blocked, or if the address is allowlisted. |
| `DELETE /internal/blocks/:kind/:value` | Lifts a block. A revoked session is **released**: the SDK stops refusing it, its score starts again from 100, and the revocation stays on record (`status: released`). A new offense revokes it again. With `kind` `user` it lifts an account restriction (URL-encode the user id). `404` when there was nothing to lift. |
| `GET`, `POST`, `DELETE /internal/allowlist[/:ip]` | Trusted addresses. Each change is a new policy version. Allowing an address does not lift a block already on it. |
| `GET /internal/policies`, `POST /internal/policies` | Versions, newest first (the first is active). Publishing needs `baseVersion` (the active one) or answers `409 stale_policy`; an invalid policy answers `400` with every problem. The engine that serves the call uses the new version at once; other instances within 30 s. |
| `GET /internal/audit`, `POST /internal/audit/verify` | Audit records (filters `action`, `actor`), and verification of the hash chain against the anchor. A broken chain answers `200` with `ok: false` and the failing records. One verification runs at a time (`409`). |

## Run it

```bash
pnpm run up                                      # Redis and Postgres (from the repo root)
export DATABASE_URL=postgresql://ztg:ztg-dev-only@localhost:5432/ztg
export ENGINE_KEY=a-local-development-key
pnpm --filter risk-engine build
pnpm --filter risk-engine migrate                # creates the `engine` schema
pnpm --filter risk-engine start                  # http://localhost:4000
```

Or in containers, next to the demo: `docker compose up -d --build`.

## Settings

See `env.example`. The engine fails at boot, listing every problem, when a setting is invalid. `ENGINE_KEY` is the secret the SDK sends and `CONSOLE_KEY` the one the console sends to `/internal/*` (optional, different from the first); in production both need at least 32 characters. `REDIS_KEY_PREFIX` must equal the SDK's, because the engine writes the keys the SDK reads.

## Webhook

When the engine blocks a session or an address, or restricts a user, it can send a signed alert to `WEBHOOK_URL`. The body is JSON: `type` (`block` or `user_restricted`), `incidentId`, `action` (`block_session`, `block_ip` or `restrict_user`), `sid`, `ip`, `score`, the `rules` that took points (with when and why), `policyVersion` and `at`. A `user_restricted` alert adds `sub` and `expiresAt`: a good moment to ask that user for a second factor or a new password at their next login.

Every request carries:

| Header | Meaning |
| --- | --- |
| `x-ztg-timestamp` | Unix seconds when this attempt was sent |
| `x-ztg-signature` | `sha256=` + HMAC-SHA256 of `<timestamp>.<body>` with `WEBHOOK_SECRET` |
| `x-ztg-delivery` | One id per alert, the same on every retry: use it to deduplicate |

A receiver must compare the signature in constant time and refuse an old timestamp (`verifySignature` in `src/webhook/signature.ts` does both). Delivery runs in the background. A network error, a timeout, `408`, `429` and `5xx` are retried up to `WEBHOOK_MAX_ATTEMPTS` times; any other answer is final. A delivery that never succeeds is logged and written to the audit log as `webhook_failed`; the block stays in force.

## Audit

Each audit record carries `hash = SHA-256(prev_hash + canonical content)`, so changing or deleting one breaks every record after it. Someone who controls the database could recompute the whole chain, so the latest hash is also copied to `AUDIT_ANCHOR_FILE` (append-only, every `AUDIT_ANCHOR_INTERVAL_SECONDS` while it changes). Put that file on its own volume, ideally write-once storage.

```bash
pnpm --filter risk-engine audit:verify   # needs DATABASE_URL and AUDIT_ANCHOR_FILE; exit code 1 when the chain fails
```

Records written after the last copy are covered by the chain but not yet by the anchor.

## Tests

```bash
pnpm --filter risk-engine test:unit     # no services needed
pnpm --filter risk-engine test:int      # needs Redis and Postgres (`pnpm run up`); each file uses its own database and key prefix
```
