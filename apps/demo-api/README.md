# demo-api

Example NestJS API protected by `@dylantovar/zero-trust-guard`, installed through the workspace as a third party would.

```bash
pnpm --filter demo-api dev     # http://localhost:3000/health
pnpm --filter demo-api test    # unit + e2e
pnpm --filter demo-api lint
```

## Configuration

The app refuses to start when the environment is invalid. Variables: `DATABASE_URL` (required), `REDIS_URL`, `PORT` (3000), `LOG_LEVEL` (info), `NODE_ENV`, `MIGRATIONS_DIR`. Local defaults match the root `docker-compose.yml`.

```bash
pnpm up                                   # Redis and Postgres
export DATABASE_URL=postgresql://ztg:ztg-dev-only@localhost:5432/ztg
pnpm --filter demo-api build && pnpm --filter demo-api migrate
```

Tests use a temporary database per file and need the compose Postgres running.

Docker (from the repo root): `docker build -f apps/demo-api/Dockerfile .`
