# Zero-Trust Guard

[![CI](https://github.com/dylan-tovar/zero-trust-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/dylan-tovar/zero-trust-guard/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@dylantovar/zero-trust-guard)](https://www.npmjs.com/package/@dylantovar/zero-trust-guard)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Zero-Trust Guard: a valid token isn't enough. A blocked session with a trust score of 15 out of 100.](docs/images/cover.png)

A stolen Bearer token works from anywhere, and a valid signature says nothing about someone walking through other people's records. Zero-Trust Guard is a NestJS guard plus a risk engine that rejects the first and blocks the second.

- **Proof of possession** ([DPoP](https://www.rfc-editor.org/rfc/rfc9449)): a copied token or a replayed request gets `401`.
- **Behaviour scoring:** enumeration (even split over several sessions of one user), bursts and repeated failures cost trust points until the session is blocked.
- **Gradual adoption:** `observe` rejects nothing, then `rate-limit`, then `full`.

> **Status:** early stage (0.x), maintained by one person, and not externally audited. Read [what it does not do](#what-it-does-not-do) and the [security policy](SECURITY.md) before relying on it in production.

**Jump to:** [Try it](#try-it-in-a-minute) · [Add it to your API](#add-it-to-your-api) · [Full mode](#enforce-full-mode) · [Scoring and console](#add-scoring-and-the-console) · [Testing](#test-it) · [Troubleshooting](#troubleshooting)

**[Read the documentation](https://dylan-tovar.github.io/zero-trust-guard/)**: concepts, guides, architecture and reference.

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

## Try it in a minute

You only need Docker.

```bash
npx @dylantovar/zero-trust-guard-cli demo
```

It starts everything from prebuilt images, creates the console user `ana` with a random password, prints it and opens the lab. That takes about a minute: the first run also downloads the images.

| Open | What you do there |
| --- | --- |
| <http://localhost:3000/lab> | Attack the demo API: steal a token, replay a request, enumerate orders |
| <http://localhost:3001> | Sign in as `ana`, see the incident and why it happened, unblock it |

**Attack lab:** the stolen token is useless on its own, and the session ends up blocked.

![Attack lab after a run: session trust at 0, every action refused, and the list of what happened.](docs/images/attack-lab.png)

**Console:** a session blocked for enumeration, with its trust score and what cost it points.

![Console incident detail: enumeration, session blocked, trust score 15 of 100 and the events behind it.](docs/images/console-incident.png)

- Use `localhost`, not `127.0.0.1`: DPoP proofs sign the URL.
- If three different users from one address are blocked within an hour, and they are at least half of the users seen there, the address is blocked too. Lift it in the console under **Active blocks**.
- Demo users are `user01@demo.test` to `user30@demo.test` and `attacker@demo.test`, password `demo-password-1`.
- Ports are published on `127.0.0.1` only, because these accounts and development keys are public.
- Stop it with `npx @dylantovar/zero-trust-guard-cli demo down`. Add `--wipe` to erase the data too.

Prefer to build from source? Clone the repository, run `ZTG_LAB_URL=http://localhost:3000/lab docker compose up -d --build --wait`, then `docker compose exec console node scripts/create-operator.ts ana` (it asks for a password, 12+ characters). `docker compose down -v` erases everything.

## Add it to your API

Requirements: Node 20+, NestJS 10, 11 or 12 on **Express** or **Fastify** (Fastify from 0.3.0), and one Redis instance (not Redis Cluster).

### Option A: the installer

From the root of your project:

```bash
npx @dylantovar/zero-trust-guard-cli init --dry-run   # shows every change, writes nothing
npx @dylantovar/zero-trust-guard-cli init             # asks before writing
docker compose -f docker-compose.zero-trust.yml up -d # Redis
```

It installs the SDK, registers the module in `observe` mode and adds the variables to `.env.example`. The generated code reads `process.env`, so your app must load `.env` itself, for example with `ConfigModule.forRoot()`. [CLI options and safety rules](packages/guard-cli/README.md).

### Option B: by hand

```bash
npm install @dylantovar/zero-trust-guard
```

```ts
import { Module } from '@nestjs/common';
import { ZeroTrustModule } from '@dylantovar/zero-trust-guard';

@Module({
  imports: [
    ZeroTrustModule.forRoot({
      mode: 'observe',
      redis: { url: process.env.REDIS_URL ?? 'redis://localhost:6379' },
    }),
  ],
})
export class AppModule {}
```

The guard is registered globally. Nothing else to wire.

### Mark your routes

```ts
import { MinTrustScore, Public } from '@dylantovar/zero-trust-guard';

@Public()                // no credentials needed, still rate limited and blockable
@Post('login') login() {}

@Get('products') list() {}   // no decorator: low risk

@MinTrustScore(70)       // sensitive: needs a trust score of 70 or more
@Post('transfers') transfer() {}
```

### Move up one mode at a time

| Mode | Rejects | Your clients must change |
| --- | --- | --- |
| `observe` | Nothing. Events carry `would_reject` | No |
| `rate-limit` | Too many requests (429), blocked sessions or addresses (403), and non-public routes while Redis is down (503) | No |
| `full` | All of the above, plus unbound tokens, replays (401) and low scores (403) | **Yes** |

Stay in each mode until its events show no legitimate traffic would be refused. Don't guess: `npx @dylantovar/zero-trust-guard-cli readiness` reads the guard's counters and tells you, per step, whether it is safe and which routes block it. To see the exact requests a stricter mode would refuse, turn on `eventStream: {}` and run `npx @dylantovar/zero-trust-guard-cli events --would-reject` (see the [SDK documentation](packages/guard-sdk/README.md#event-stream)).

### With an AI coding agent

The [`zero-trust-guard-setup` skill](skills/zero-trust-guard-setup) teaches an agent to integrate the guard safely: it inspects your project, starts in `observe`, never touches secrets and warns about what would break in `full`. For Claude Code, from a clone of this repository:

```bash
mkdir -p <your-project>/.claude/skills
cp -r skills/zero-trust-guard-setup <your-project>/.claude/skills/
```

Then ask: *"Add zero-trust-guard to this API"*.

## Enforce full mode

Three things have to be true.

**1. The API knows how to verify tokens.**

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com',   // the origin your clients call
  accessToken: {
    issuer: 'https://auth.example.com',
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/jwks')), // from `jose`
  },
  onEngineDown: 'fail-open',                 // until you run the risk engine
});
```

Without the risk engine, keep `onEngineDown: 'fail-open'`: the default answers `503` on every route with a minimum score.

**2. Your login issues tokens bound to the client's key** (`cnf.jkt`) with a session id (`sid`). If you have no issuer that does this, the SDK includes one:

```ts
TokenIssuerModule.forRoot({ issuer, audience, key: privateKey }); // from '@dylantovar/zero-trust-guard/tokens'

@Public() @Post('auth/login')
async login(@Headers('dpop') proof: string) {
  // check the credentials first
  const t = await this.issuer.issueForProof(proof, { method: 'POST', htu: `${origin}/auth/login`, sub: user.id });
  return { access_token: t.accessToken, token_type: t.tokenType, expires_in: t.expiresIn };
}
```

A complete working login, with refresh tokens, is in [`apps/demo-api`](apps/demo-api).

Already use Keycloak? It can issue these tokens itself, with no login code of yours: see [`examples/keycloak`](examples/keycloak).

**3. Your clients sign every request.**

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.create(); // the private key never leaves the client
const res = await client.fetch('http://localhost:3000/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'user01@demo.test', password: 'demo-password-1' }),
});
client.setAccessToken((await res.json()).access_token);
await client.fetch('http://localhost:3000/products');
```

In a browser, `DpopClient.persistent({ name: 'my-app' })` keeps the key in IndexedDB across reloads (from version 0.1.1).

All options, headers and reason codes: [SDK documentation](packages/guard-sdk/README.md).

## Add scoring and the console

The guard works alone. The risk engine adds behaviour scoring, automatic blocks, audit and the console. One command writes a production setup into your project, with random keys:

```bash
npx @dylantovar/zero-trust-guard-cli deploy
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust up -d --wait
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust exec console node scripts/create-operator.ts ana
```

The console is then at <http://localhost:3001>. If your app already has a Redis, add `--redis-url`. HTTPS, backups and upgrades: [deployment guide](docs/DEPLOY.md).

Then point your app at the **same Redis** and at the engine:

```bash
REDIS_URL=redis://:<REDIS_PASSWORD>@localhost:6379
ENGINE_URL=http://localhost:4000
ENGINE_KEY=<ENGINE_KEY>
```

```ts
riskEngine: { url: process.env.ENGINE_URL!, apiKey: process.env.ENGINE_KEY! },
```

- Use one Redis for the app and the engine. The values in `<>` are in `.env.zero-trust`. If `docker-compose.zero-trust.yml` is running, stop it first: both use port 6379.
- The engine scores **sessions**. In `full` mode the session id is the token's `sid`. In the other modes, set `sessionId: (req) => ...` using something available before your own guards run, or no session gets scored.
- If you use `redis.keyPrefix`, give the engine the same value in `REDIS_KEY_PREFIX`.

Scoring rules and webhooks: [risk engine](apps/risk-engine/README.md). Operator screens: [console](apps/console/README.md).

## Test it

### Check your own API

| Mode | Do this | Expect |
| --- | --- | --- |
| `observe` | Send any request | Normal answer, and one event in the app log |
| `rate-limit` | Send more than 100 requests in a minute from one session or address | `429` with `Retry-After` |
| `full` | `curl -i https://your-api/protected` with no token | `401` |
| `full` | Send a valid token as `Authorization: Bearer` | `401` |
| `full` | Send the same signed request twice | `401` with `"reason":"replay"` |

### Attack the demo from a script

With the stack running, this enumerates other users' orders until the session is blocked. It needs Node 24 and pnpm:

```bash
pnpm install && pnpm build
node apps/demo-api/scripts/demo-attack.mjs
```

### Run the test bench

```bash
docker compose run --rm --build bench   # full report under bench-results/
docker compose run --rm bench --smoke   # short regression check
```

It only targets this project's demo API. [Scenarios and options](packages/purple-bench/README.md).

### Run the project's tests

Requires Node 24, pnpm 12 and Docker.

```bash
pnpm install
docker compose up -d redis postgres
pnpm lint && pnpm build && pnpm test && pnpm test:int
```

The integration tests expect the compose database with its development password `ztg-dev-only`. If your Postgres uses another one, export `DATABASE_URL` and run `pnpm exec turbo run test test:int --env-mode=loose`. Use `docker compose`, not `pnpm up`: in pnpm, `up` is the alias of `pnpm update`.

## Troubleshooting

| You see | Cause and fix |
| --- | --- |
| `503 engine_down` | No engine heartbeat. Start the engine, or set `onEngineDown: 'fail-open'` |
| `503 redis_unavailable` | The app cannot reach `REDIS_URL` |
| `401 invalid_dpop` on every request | `publicOrigin` differs from the URL the client signs, or the client clock is off by more than 60 s |
| `401 invalid_token` | Issuer, audience, key or expiry do not match |
| `403 blocked` | The session or address is blocked. Lift it in the console |
| No incidents in the console | `riskEngine` missing, different `ENGINE_KEY`, different Redis, or no session id |
| The app does not start | Options are validated at boot: read the error message |

## Results

Measured with [`purple-bench`](packages/purple-bench/README.md) on a laptop (Apple M2) against the demo API. These are local test results, not production figures.

| Metric | Goal | Result |
| --- | --- | --- |
| Replay and stolen-token rejection | 100 % | **100 %** (40/40) |
| Burst and enumeration detection, reserved scenarios | ≥ 90 % | **100 %** (20/20) |
| Legitimate users affected | < 1 % | **0 %** (0/300) |
| Latency added by the guard, p95 | < 15 ms | **2.2 ms** |
| Time to block, p95 | < 2 s | **4.0 s, goal missed** |

- **Why the miss:** a slower enumeration with valid reads mixed in takes longer to cross the thresholds. It was left as measured, because tuning against a reserved scenario would make the result meaningless.
- **Known false negatives:** an enumeration paced 7 seconds or more apart with valid reads mixed in, and one spread over four or more different accounts, [escape detection](docs/bench/robustness.md).
- All rows come from [one full run](docs/bench/current.md) on 11 December 2026.

Full report and method: [docs/bench](docs/bench/README.md). Run it yourself with `docker compose run --rm --build bench`.

## What it does not do

| Not covered | Why |
| --- | --- |
| XSS or a compromised device | The attacker can sign valid proofs with the victim's key |
| Authorization | Each controller must still check who owns the resource |
| DDoS, or replacing a WAF | The request has already reached your server |
| Redis Cluster | A single Redis instance only |

## Repository

| Folder | What it is |
| --- | --- |
| `packages/guard-sdk` | The NestJS SDK, `@dylantovar/zero-trust-guard` |
| `packages/guard-cli` | `@dylantovar/zero-trust-guard-cli`: `init`, `demo`, `deploy`, `readiness` and `events` |
| `packages/contracts` | Shared event and internal API types |
| `packages/purple-bench` | Attack and legitimate-traffic test bench |
| `apps/demo-api` | Example API protected by the SDK, with the attack lab |
| `apps/risk-engine` | Scores sessions, blocks, audits and alerts |
| `apps/console` | Operator console: incidents, blocks, allowlist, policies, audit |
| `docs` | [Design decisions](docs/DECISIONS.md), [release guide](docs/RELEASING.md), bench results |

Variables are documented in [env.example](env.example). CI runs lint, tests, image builds, security scans and a short bench run. Releases: [docs/RELEASING.md](docs/RELEASING.md). AWS deployment is not part of the repository yet.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Security

To report a vulnerability, follow the [security policy](SECURITY.md). Please do not open a public issue.

## License

[MIT](LICENSE)
