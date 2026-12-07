# zero-trust-guard

Monorepo for the Zero-Trust Guard NestJS SDK and its supporting apps.

| Folder | What it is |
| --- | --- |
| `packages/guard-sdk` | The NestJS SDK, published as `@dylantovar/zero-trust-guard` |
| `packages/guard-cli` | `npx @dylantovar/zero-trust-guard-cli init`: installs and configures the SDK in a NestJS project |
| `packages/contracts` | Shared types (NDJSON event, internal API) |
| `packages/purple-bench` | Test bench: detection, false positives and latency ([results](docs/bench/README.md)) |
| `apps/demo-api` | Example API protected by the SDK |
| `apps/risk-engine` | Headless service that scores sessions from the SDK's events, blocks, audits and alerts (v0.2) |
| `apps/console` | Web console for operators: incidents, blocks, allowlist, policies and the audit chain (v0.3) |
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

Full stack in Docker (Redis, PostgreSQL, the demo and the risk engine): `docker compose --profile full up -d --build --wait`, then `docker compose exec demo-api node dist/seed/seed.js`. The demo then sends its events to the engine, so a session that enumerates other people's orders loses score and is refused on sensitive routes. See `apps/risk-engine/README.md`. The console runs at <http://localhost:3001> once you create an operator: `docker compose exec console node scripts/create-operator.ts <username>` (see `apps/console/README.md`).
