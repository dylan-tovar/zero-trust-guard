# Decisions

## 2026-12-05 — Phase 0

- **npm scope is `@dylantovar`.** Resolves the PRD 0 open question; the owner already publishes under it.
- **SDK peer range is `^10 || ^11 || ^12`.** PRD 0 proposed `^10 || ^11`, but Nest CLI now scaffolds NestJS 12.
- **demo-api keeps the Nest CLI 12 toolchain** (ESM, Vitest, oxlint). `@nestjs/observe` and `@nestjs/mau` were removed: they send telemetry to an external service and PRD 0 does not need them.
- **Packages compile to CommonJS with `module: nodenext`.** The root uses TypeScript 7; the demo keeps the TypeScript version Nest CLI pins.
- **`lint` depends on `^build` in Turborepo.** Type-aware lint in the demo needs the SDK's `.d.ts` files.
- **The SDK does not import `contracts` yet.** Importing a private package would break the published typings; settling how `contracts` ships with the SDK is still open (PRD 0).
- **Compose uses development defaults for Postgres**, overridable through `.env`, so `docker compose up -d redis postgres` works without a `.env` file (CI included).

## 2026-12-06 — Phase 1 (SDK v0.1)

- **Redis client is `ioredis`.** Already a dependency; `defineCommand` runs the Lua script through EVALSHA.
- **One access-token issuer, verified with a key set** (key, JWK or `createRemoteJWKSet`). Multiple issuers are out of v0.1.
- **Modes are `observe | rate-limit | full`.** The Phase 0 `enforce` mode is gone.
- **The SDK owns its event types in v0.1**, so the published typings never import the private `contracts` package.
- **Route sensitivity comes from `@MinTrustScore(n)` with n > 0.** Undecorated authenticated routes are low risk; `@Public()` routes are public. No extra decorator.
- **`@Public()` skips credentials, not protection.** Public routes still go through the IP pre-limit, blocks and the per-IP rate limit; if Redis is down they fail open and the event is flagged `degraded`. This is how the PRD failure matrix ("public route: allow and log") applies to login-style endpoints.
- **`observe` and `rate-limit` neither demand nor validate tokens or proofs.** Only the checks the PRD marks "registra" produce `would_reject`: limits, blocks, score (and Redis outages).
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

## 2026-12-06 — demo-api (PRD 2)

- **Data access is `pg` with hand-written SQL**, behind repositories that take a `Queryable`, so a service can run several repositories in one transaction. Migrations are plain SQL files with a checksum; an applied file that is edited is refused. Everything lives in the `demo` schema of the shared Postgres.
- **Tests run on a throwaway database** (`createTestDatabase`), never the development data.
- **Passwords use `scrypt` from `node:crypto`**, not `bcrypt`: `bcrypt` needs a native build step that pnpm blocks by default, and `scrypt` is memory-hard and adds no dependency.
- **Errors share one `{ error, reason }` shape** with the SDK. Bodies that already have it pass through the filter untouched; unexpected errors never leak their message.
- **The login limit is the SDK's per-IP limit** on `@Public` routes, not `@nestjs/throttler`, so two limiters do not overlap and the 30 simulated users can log in from one IP.
- **`ZeroTrustModule.forRootAsync` was added to the SDK** (additive). The demo's verification key is loaded at boot, and the static `forRoot` needed it at import time; any third party with a runtime-loaded key hits the same wall. It also removed the last direct `process.env` read from the demo.
- **The demo runs the SDK with `onEngineDown: 'fail-open'` for v0.1.** There is no engine heartbeat before v0.2, so `fail-closed-sensitive` would answer 503 on every route with a minimum score. Switch it when the engine ships.
- **The demo verifies access tokens itself** (`AccessTokenGuard`), whatever mode the SDK runs in. The SDK guard attaches no claims to the request, and ownership checks must not depend on another layer being on.
- **Refresh reuse revokes the session only when the presenter holds the key.** A proof from another key answers `dpop_mismatch` and changes nothing, so a leaked old refresh token cannot be used to kill the owner's session. Concurrent rotation is serialized per session with an advisory lock.
- **`REDIS_KEY_PREFIX` is configurable**, as the PRD already says for shared Redis. Tests use a unique prefix per app: without it, per-IP counters leaked between test files and produced 429s.
- **The compose `demo-api` service runs with `NODE_ENV=development`.** The image sets production, where the app requires `ACCESS_TOKEN_PRIVATE_JWK` and the seed refuses to run, so the documented `docker compose --profile full` flow could not work. Compose is the local demo, not a deployment; a real deployment keeps production and sets the key.
- **Runtime imports must live in `dependencies`.** `jose` sat in `devDependencies` and the production image failed at boot while every test passed. Only running the built image catches this class of bug.
