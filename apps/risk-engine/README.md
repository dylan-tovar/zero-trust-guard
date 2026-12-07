# risk-engine

The analyst behind `@dylantovar/zero-trust-guard`. It works in the background, never on the request path: it ingests the SDK's events, scores each session from 0 to 100, blocks and revokes the critical ones, keeps an audit trail that cannot be rewritten silently, and sends a signed webhook when it blocks.

## Run it

```bash
pnpm up                                          # Redis and Postgres (from the repo root)
export DATABASE_URL=postgresql://ztg:ztg-dev-only@localhost:5432/ztg
export ENGINE_KEY=a-local-development-key
pnpm --filter risk-engine build
pnpm --filter risk-engine migrate                # creates the `engine` schema
pnpm --filter risk-engine start                  # http://localhost:4000
```

Or in containers, next to the demo: `docker compose --profile full up -d --build`.

## Settings

See `env.example`. The engine fails at boot, listing every problem, when a setting is invalid. `ENGINE_KEY` is the secret the SDK sends; in production it needs at least 32 characters. `REDIS_KEY_PREFIX` must equal the SDK's, because the engine writes the keys the SDK reads.

## Tests

```bash
pnpm --filter risk-engine test:unit     # no services needed
pnpm --filter risk-engine test:int      # needs Redis and Postgres (`pnpm up`); each file uses its own database and key prefix
```
