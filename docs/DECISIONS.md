# Decisions

## 2026-12-05 — Phase 0

- **npm scope is `@dylantovar`.** The owner already publishes under it.
- **SDK peer range is `^10 || ^11 || ^12`.** The first plan was `^10 || ^11`, but Nest CLI now scaffolds NestJS 12.
- **demo-api keeps the Nest CLI 12 toolchain** (ESM, Vitest, oxlint). `@nestjs/observe` and `@nestjs/mau` were removed: they send telemetry to an external service and the project does not need them.
- **Packages compile to CommonJS with `module: nodenext`.** The root uses TypeScript 7; the demo keeps the TypeScript version Nest CLI pins.
- **`lint` depends on `^build` in Turborepo.** Type-aware lint in the demo needs the SDK's `.d.ts` files.
- **The SDK does not import `contracts` yet.** Importing a private package would break the published typings; settling how `contracts` ships with the SDK is still open.
- **Compose uses development defaults for Postgres**, overridable through `.env`, so `docker compose up -d redis postgres` works without a `.env` file (CI included).

## 2026-12-06 — Phase 1 (SDK v0.1)

- **Redis client is `ioredis`.** Already a dependency; `defineCommand` runs the Lua script through EVALSHA.
- **One access-token issuer, verified with a key set** (key, JWK or `createRemoteJWKSet`). Multiple issuers are out of v0.1.
- **Modes are `observe | rate-limit | full`.** The Phase 0 `enforce` mode is gone.
- **The SDK owns its event types in v0.1**, so the published typings never import the private `contracts` package.
- **Route sensitivity comes from `@MinTrustScore(n)` with n > 0.** Undecorated authenticated routes are low risk; `@Public()` routes are public. No extra decorator.
- **`@Public()` skips credentials, not protection.** Public routes still go through the IP pre-limit, blocks and the per-IP rate limit; if Redis is down they fail open and the event is flagged `degraded`. This is how the failure rule "public route: allow and log" applies to login-style endpoints.
- **`observe` and `rate-limit` neither demand nor validate tokens or proofs.** Only the checks that are recorded rather than enforced produce `would_reject`: limits, blocks, score (and Redis outages).
- **In `full`, bound tokens must use the `DPoP` authorization scheme.** `Bearer` with a bound token is rejected as `invalid_token` (no downgrade).
- **`rate.ipLimit` (default `limit * 10`) configures the in-memory per-IP pre-limit**; it is per process, Redis stays the source of truth.

## 2026-12-06 — guard-cli

- **The CLI mirrors the `nestjs-auth-kit` stack** (ESM, commander, EJS, chalk), with `@inquirer/prompts` and `node:fs/promises` instead of `inquirer` and `fs-extra`.
- **Every step plans first and writes later.** Steps return actions; the preview, `--dry-run` and the real run share them. Nothing is written until the user confirms, and a file that changed meanwhile is never overwritten.
- **Install runs before any file is written**, so a failed install leaves the project untouched.
- **`AppModule` edits are exact text insertions guided by the syntax tree** (ts-morph), so every other byte stays as it was. Anything unusual produces a snippet instead of an edit.
- **The CLI refuses to hang**: no terminal and no `--yes` is an error.
- **`--mode full` is generated completely** (access token from env vars, `jose` installed) but is only compile-checked end to end, since it cannot start without real token settings.
- **`ACCESS_TOKEN_JWKS_URL` empty makes the app fail at boot** (`new URL('')`), which is the intended fail-fast; SDK also rejects an empty issuer or audience.

## 2026-12-06 — demo-api

- **Data access is `pg` with hand-written SQL**, behind repositories that take a `Queryable`, so a service can run several repositories in one transaction. Migrations are plain SQL files with a checksum; an applied file that is edited is refused. Everything lives in the `demo` schema of the shared Postgres.
- **Tests run on a throwaway database** (`createTestDatabase`), never the development data.
- **Passwords use `scrypt` from `node:crypto`**, not `bcrypt`: `bcrypt` needs a native build step that pnpm blocks by default, and `scrypt` is memory-hard and adds no dependency.
- **Errors share one `{ error, reason }` shape** with the SDK. Bodies that already have it pass through the filter untouched; unexpected errors never leak their message.
- **The login limit is the SDK's per-IP limit** on `@Public` routes, not `@nestjs/throttler`, so two limiters do not overlap and the 30 simulated users can log in from one IP.
- **`ZeroTrustModule.forRootAsync` was added to the SDK** (additive). The demo's verification key is loaded at boot, and the static `forRoot` needed it at import time; any third party with a runtime-loaded key hits the same wall. It also removed the last direct `process.env` read from the demo.
- **The demo runs the SDK with `onEngineDown: 'fail-open'` for v0.1.** There is no engine heartbeat before v0.2, so `fail-closed-sensitive` would answer 503 on every route with a minimum score. Switch it when the engine ships.
- **The demo verifies access tokens itself** (`AccessTokenGuard`), whatever mode the SDK runs in. The SDK guard attaches no claims to the request, and ownership checks must not depend on another layer being on.
- **Refresh reuse revokes the session only when the presenter holds the key.** A proof from another key answers `dpop_mismatch` and changes nothing, so a leaked old refresh token cannot be used to kill the owner's session. Concurrent rotation is serialized per session with an advisory lock.
- **`REDIS_KEY_PREFIX` is configurable**, so that several apps can share one Redis. Tests use a unique prefix per app: without it, per-IP counters leaked between test files and produced 429s.
- **The compose `demo-api` service runs with `NODE_ENV=development`.** The image sets production, where the app requires `ACCESS_TOKEN_PRIVATE_JWK` and the seed refuses to run, so the documented `docker compose --profile full` flow could not work. Compose is the local demo, not a deployment; a real deployment keeps production and sets the key.
- **Runtime imports must live in `dependencies`.** `jose` sat in `devDependencies` and the production image failed at boot while every test passed. Only running the built image catches this class of bug.

## 2026-12-07 — risk engine

- **All window state lives in Redis** (counters, distinct sets, streaks, cooldowns), so the engine keeps no state of its own, survives a restart and can run several instances. Score changes are one Lua step per session.
- **Redis acts first, PostgreSQL follows.** The block takes effect without waiting for the database; a block that could not be recorded stays in a pending list and is retried (boot and every 30 s), idempotently.
- **The engine owns its event schema.** `packages/contracts` keeps a reference copy; the SDK does not import it. Ids (`eventId`, `sid`) are limited to `[A-Za-z0-9_.-]` so they cannot forge Redis keys.
- **Events reach the engine through a bounded, in-memory, session-sharded queue.** Not durable on purpose: the SDK emitter is best effort (TEL-01) and both sides count what they lose. A full queue refuses the whole batch (`503`).
- **Each rule fires once per window** (cooldown claim), not once per request. 5xx answers neither count as failures nor break a failure streak: they are not the session's doing.
- **IP blocks need several blocked sessions from one address**, so a shared NAT is not punished for one user.
- **Audit chain:** one writer (advisory lock) inside the transaction of the audited change, so a record exists if and only if the change does. The latest hash is copied to an append-only file on its own volume; verification (`pnpm audit:verify`) catches altered, deleted and reordered records, a chain recomputed in full, and records cut from the end. Records after the last copy are covered by the chain only.
- **Webhook:** HMAC-SHA256 over `<timestamp>.<body>`, one delivery id across retries, background delivery with bounded retries, no redirects; a delivery that never succeeds is audited as `webhook_failed`.
- **SDK emitter:** events leave as the response closes, so they carry the status the client received (a handler's own 404 included) and the time taken. It is additive: a custom `eventSink` replaces everything, an empty `riskEngine` (as the CLI template can write) means no engine, and a response without `once` still emits at once. The buffer is bounded (1000), the oldest events are dropped and counted, and nothing the emitter does can fail a request.
- **`engine.sessions.user_id` stays empty** until an event carries the user; today events carry the session only.

## 2026-12-07 — internal API for the console (ENG-01)

- **The console has its own key (`CONSOLE_KEY`)**, never the SDK's. The SDK runs inside the protected application, which is the likelier thing to leak; it must not be able to unblock sessions or edit policies. Without the key the API refuses everyone, so a deployment that forgets it is closed, not open.
- **Every write names an operator and a reason**, and is audited in the same transaction as the change. The operator is a name the console sends (the console authenticates people; the engine trusts its service key), recorded as `operator:<name>`.
- **Unblocking a revoked session releases it** (`released`) instead of restoring it. The revocation stays on record, `active` stays unreachable, and a new offense revokes it again. The alternative, leaving revoked sessions final, would have made false positives unfixable.
- **A released session starts clean**: its rule windows and cooldowns are cleared, and a block that was applied but not yet recorded is forgotten, or `reconcile()` would revoke it again.
- **Allowlist and policy changes are policy versions**, published under the policy lock: simultaneous changes cannot both win (`409 stale_policy`), and every version keeps its author and reason.
- **Redis acts first, PostgreSQL follows**, as for automatic blocks; a call that failed after Redis can be repeated. A repeated unblock answers `404` rather than success, so the console shows that nothing happened.

## 2026-12-07 — console

- **Operators are the console's own** (several, username and password), kept in a `console` schema of the same PostgreSQL. The engine's database is never read: the console only speaks `/internal/*`. There is no sign-up; operators are created from the command line, with the password never in an argument.
- **Everything renders on the server.** The browser has no API to call: pages are Server Components and changes are Server Actions, so `CONSOLE_KEY` never leaves the server and no endpoint answers to a page from another site. The only route is `/api/health`, which reports on the console's own database (the engine being down must not make it look dead).
- **Sessions are server-side and revocable**, not signed cookies: ending one, deactivating an operator or resetting a password takes effect on the next request. Only a hash of the token is stored.
- **Two checks on every request**: `proxy.ts` is only the cheap first line (it cannot tell a real cookie from a made-up one); `verifySession()` asks the database in every page and action. Server Actions are public endpoints, so each one authenticates and checks the CSRF token itself.
- **The operator in an action is the session's.** The form never carries it, and the reason is mandatory, because the engine writes both into the hash chain.
- **Confirmation is a `<details>`** (button, then summary and reason), not `window.confirm`: it can say what will happen, collects the reason, and works before the page's scripts load.
- **A policy edit is a new version on top of the one loaded.** The action re-reads the active version and refuses if it moved; the allowlist is kept from it, since it has its own screen.
- **Errors shown are the console's words.** The engine's body and network errors can hold addresses, paths or the key; only a short plain-text explanation of a refused change is passed on.
- **The image runs in production mode** (32+ character key). The local Compose stack sets `CONSOLE_INSECURE_COOKIE=true`, because Safari does not keep Secure cookies on `http://localhost`; deployments keep the Secure cookie. The dev key in compose is now 32+ characters, for the engine as well, so both agree.
- **Behind a reverse proxy the login lock uses `X-Forwarded-For`.** The console is not meant to be reachable any other way; if it were, a client could choose its own address and dodge the per-address limit (the per-username limit still holds).


## 2026-12-07 — purple-bench

- **Own TypeScript scenarios, k6 only for latency.** Scenarios use the SDK's own `DpopClient`, so they exercise what a consumer runs; k6 gives the p95 a standard tool and needs its own small proof signer. Without k6 the metric is "not measured", never met.
- **The bench owns its processes.** It starts the engine and the demo from `dist` over a temporary database, with a new Redis prefix per run, so no IP block or counter leaks between runs. Every simulated user shares one IP; cross-session IP blocking is therefore not measured.
- **Targets are an allowlist of whole origins**, checked on every request, with redirects not followed.
- **Reserved scenarios are never tuned against.** `scenarios/reserved.ts` runs once per version.
- **New `rateAbuse` rule.** A burst only fed `repeatedFailures`, so no weight could block it without punishing every run of errors.
- **Calibrated defaults block on two signals** (enumeration or rate abuse, plus repeated failures). The cost: a legitimate client that retries blindly into the rate limit gets its session blocked.
- **A stored policy loads a newer rule switched off.** Upgrading neither stops the engine nor starts scoring with something no operator chose.
- **Known gap:** every error renews the repeated-failures window, so errors spaced under 60 s add up without limit. Left as is; worth revisiting.
- **Upgrade the engine before the console:** the new console expects every rule in a policy.

## 2026-12-07 — local stack and CI

- **AWS waits.** Terraform, the budget, the IaC scan, OIDC towards AWS and CloudWatch alarms are part 2: deploying something still being tuned costs money and mixes two kinds of failure.
- **`docker compose up` starts everything**; the demo seeds an empty database on start and never overwrites an existing one.
- **Package managers are removed from the app images.** They only run `node`, and `npm`'s own dependencies were every HIGH finding of the scan.
- **One scanner, Trivy**, for images, secrets and Dockerfiles, plus `pnpm audit` for what ships. Its action and binary are pinned to versions published after its March 2026 compromise.
- **CI runs the bench as a smoke check**: refusals, blocks and false positives, never times or latency, never the reserved scenarios.
- **Releases use npm trusted publishing**, behind a manual approval; the first publication is manual because npm only trusts workflows for packages that exist.

## 2026-12-10 — token binding

- **DPoP, not mTLS.** The SDK is a library added to an existing NestJS API: mTLS would require a certificate infrastructure and proxy changes, and is awkward in browsers. DPoP needs only the package. The price is replay protection, which the SDK implements with `jti` in Redis.

## 2026-12-10 — scoring approach

- **Fixed rules, not anomaly detection.** There is no production traffic to train a model on, and an operator has to understand why a session was blocked to decide whether to lift it. The price is that someone who knows the thresholds can stay under them.

## 2026-12-10 — rate limit window

- **Fixed windows, not sliding ones.** A fixed window needs one counter and keeps the script that runs on every request small. The limit exists to stop abuse, not to bill usage, so allowing close to twice the limit around a reset is acceptable.

## 2026-12-10 — default limits

- **100 requests per minute and 60 s of clock tolerance are starting points**, not measured values. The rate limit is the one most likely to need tuning: `observe` and `readiness` show the effect before it rejects anyone.

## 2026-12-11 — a harder bench and enumeration per user

- **Legitimate traffic is 300 users, not 30,** and four in ten also double click, reload, follow a link to someone else's order or retry. With 30, "no false positives" could not support a goal of under 1 %. They run in groups of 30, because they share one IP and more at once would measure the per-IP limit.
- **`sweep` and `distributed` measure, they never gate.** They map where an attacker escapes; detection claims stay with the reserved scenarios.
- **New `accountEnumeration` rule.** `distributed` showed an enumeration split over four sessions raising no incident at all, because every counter was per session.
- **Counted per user, punished per session.** It takes points only from a session with 3 refused paths of its own, so the account's owner is not blocked for what someone else does with it.
- **85 points, enough to block alone.** At 60 the attack would be visible but would carry on. This is the one exception to blocking on two signals.
- **Not covered:** a search spread over different users, which would need a per-IP signal with a real risk of punishing shared addresses; and bursts that end before the engine, which scores asynchronously, has blocked them.
