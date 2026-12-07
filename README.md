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

## Run it

Only Docker is needed:

```bash
docker compose up -d --build --wait
```

That starts Redis, PostgreSQL, the demo API (<http://localhost:3000>), the risk engine and the console (<http://localhost:3001>), and seeds the demo the first time. Ports are published on `127.0.0.1` only: the demo accounts and development keys are public. A session that enumerates other people's orders loses score and gets blocked (see `apps/risk-engine/README.md`). To use the console, create an operator: `docker compose exec console node scripts/create-operator.ts <username>`.

Measure it with the test bench: `docker compose run --rm --build bench` (see `packages/purple-bench/README.md`).

## Develop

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

CI runs lint, tests, image builds, security scans and a short bench run. Releases: `docs/RELEASING.md`. AWS deployment is not part of the repository yet.

## License

MIT
