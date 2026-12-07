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
