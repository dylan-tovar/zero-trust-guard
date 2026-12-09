# Zero-Trust Guard

[![CI](https://github.com/dylan-tovar/zero-trust-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/dylan-tovar/zero-trust-guard/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@dylantovar/zero-trust-guard)](https://www.npmjs.com/package/@dylantovar/zero-trust-guard)

A stolen Bearer token works from anywhere, and a valid signature says nothing about someone walking through other people's records. Zero-Trust Guard is a NestJS guard plus a risk engine that rejects the first and blocks the second.

- **Proof of possession** ([DPoP](https://www.rfc-editor.org/rfc/rfc9449)): a copied token or a replayed request gets `401`.
- **Behaviour scoring:** enumeration, bursts and repeated failures cost trust points until the session is blocked.
- **Gradual adoption:** `observe` rejects nothing, then `rate-limit`, then `full`.

## Try the attacks

Only Docker is needed:

```bash
docker compose up -d --build --wait
docker compose exec console node scripts/create-operator.ts <username>
```

1. Open the **attack lab** at <http://localhost:3000/lab> and run the attack.
2. Open the **console** at <http://localhost:3001> to see the incident, why it happened, and unblock it.

Ports are published on `127.0.0.1` only: the demo accounts and development keys are public.

## How it works

```mermaid
flowchart LR
  C[Client] -->|token + DPoP proof| G
  subgraph API[Your NestJS API]
    G[ZeroTrustGuard] --> H[Controller]
  end
  G <-->|blocks, replay, limits, score| R[(Redis)]
  G -.->|events, asynchronous| E[Risk engine]
  E -->|score, blocks| R
  E --> P[(PostgreSQL<br/>incidents, audit chain)]
  O[Operator] --> W[Console] --> E
```

The guard decides inside the request using Redis. The engine scores behaviour in the background, so telemetry never delays a response.

## Results

Measured with [`purple-bench`](packages/purple-bench/README.md) on a laptop (Apple M2) against the demo API. These are local test results, not production figures.

| Metric | Goal | Result |
| --- | --- | --- |
| Replay and stolen-token rejection | 100 % | **100 %** (40/40) |
| Burst and enumeration detection, reserved scenarios | ≥ 90 % | **100 %** (20/20) |
| Legitimate users affected | < 1 % | **0 %** (0/30) |
| Latency added by the guard, p95 | < 15 ms | **2.05 ms** |
| Time to block, p95 | < 2 s | **5.0 s, goal missed** |

- **Why the miss:** a slower enumeration with valid reads mixed in takes longer to cross the thresholds. It was left as measured, because tuning against a reserved scenario would make the result meaningless.
- **Known false negative:** an enumeration paced 10 seconds apart, with valid reads, [escapes detection](docs/bench/known-false-negative.md).

Full report and method: [docs/bench](docs/bench/README.md). Run it yourself with `docker compose run --rm --build bench`.

## What it does not do

| Not covered | Why |
| --- | --- |
| XSS or a compromised device | The attacker can sign valid proofs with the victim's key |
| Authorization | Each controller must still check who owns the resource |
| DDoS, or replacing a WAF | The request has already reached your server |
| Redis Cluster, Fastify | A single Redis instance and NestJS on Express only |

## Use it in your API

```bash
npm install @dylantovar/zero-trust-guard
# or let the CLI set it up in an existing project
npx @dylantovar/zero-trust-guard-cli init
```

```ts
ZeroTrustModule.forRoot({
  mode: 'observe', // rejects nothing; events show what would be rejected
  redis: { url: process.env.REDIS_URL! },
});
```

Configuration, modes, decorators and responses: [SDK documentation](packages/guard-sdk/README.md). The [installer CLI](packages/guard-cli/README.md) sets it up in an existing project.

## Repository

| Folder | What it is |
| --- | --- |
| `packages/guard-sdk` | The NestJS SDK, `@dylantovar/zero-trust-guard` |
| `packages/guard-cli` | `init` command that installs and configures the SDK |
| `packages/contracts` | Shared event and internal API types |
| `packages/purple-bench` | Attack and legitimate-traffic test bench |
| `apps/demo-api` | Example API protected by the SDK, with the attack lab |
| `apps/risk-engine` | Scores sessions, blocks, audits and alerts |
| `apps/console` | Operator console: incidents, blocks, allowlist, policies, audit |
| `docs` | PRDs, [design decisions](docs/DECISIONS.md), bench results |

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

The demo reads `.env` from its own folder first and from the repository root second. Variables are documented in `env.example`.

CI runs lint, tests, image builds, security scans and a short bench run. Releases: [docs/RELEASING.md](docs/RELEASING.md). AWS deployment is not part of the repository yet.

## License

MIT
