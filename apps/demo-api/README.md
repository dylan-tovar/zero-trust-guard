# demo-api

Example NestJS API protected by `@dylantovar/zero-trust-guard`, installed through the workspace as a third party would.

```bash
pnpm --filter demo-api dev     # http://localhost:3000/health
pnpm --filter demo-api test    # unit + e2e
pnpm --filter demo-api lint
```

Docker (from the repo root): `docker build -f apps/demo-api/Dockerfile .`
