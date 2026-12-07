# zero-trust-guard

Monorepo for the Zero-Trust Guard NestJS SDK and its supporting apps.

| Folder | What it is |
| --- | --- |
| `packages/guard-sdk` | The NestJS SDK, published as `@dylantovar/zero-trust-guard` |
| `packages/guard-cli` | `npx @dylantovar/zero-trust-guard-cli init`: installs and configures the SDK in a NestJS project |
| `packages/contracts` | Shared types (NDJSON event, internal API) |
| `packages/purple-bench` | Test bench (v0.4) |
| `apps/demo-api` | Example API protected by the SDK |
| `infra/` | Postgres init script and Terraform (v0.5) |
| `docs/` | PRDs, threat model and decisions |

## Getting started

Requires Node 24, pnpm 12 and Docker.

```bash
cp env.example .env
pnpm install
pnpm up                 # redis + postgres
pnpm --filter demo-api build && pnpm --filter demo-api migrate && pnpm --filter demo-api seed
pnpm build && pnpm test && pnpm test:int
pnpm dev                # run the apps in watch mode
```

The demo reads `.env` from its own folder first and from the repository root second. Variables are documented in `env.example`; see `apps/demo-api/README.md` for what each one does.

Full stack in Docker: `docker compose --profile full up -d --build --wait`, then `docker compose exec demo-api node dist/seed/seed.js`.
