# @dylantovar/zero-trust-guard-cli

Sets up [`@dylantovar/zero-trust-guard`](../guard-sdk) in a NestJS project (Express or Fastify) in one command, in `observe` mode, so nothing is rejected until you decide.

```bash
npx @dylantovar/zero-trust-guard-cli init
```

Run it from the root of your project. It shows every change as a diff and asks before writing.

## Try the demo

```bash
npx @dylantovar/zero-trust-guard-cli demo
```

Starts the whole demo (API, risk engine, console, Redis and PostgreSQL) from prebuilt images, creates the console user `ana` with a random password, prints it and opens the attack lab. Needs Docker with Compose; no clone and no build. It publishes only ports 3000 and 3001 on `127.0.0.1`, so a Redis or PostgreSQL of your own never conflicts.

```bash
npx @dylantovar/zero-trust-guard-cli demo down          # stop it, keep the data
npx @dylantovar/zero-trust-guard-cli demo down --wipe   # stop it and erase the data
```

Running `demo` again starts it back and gives `ana` a new password. Use `--no-open` to skip the browser. The compose file lives in `~/.zero-trust-guard/demo`. The images are tagged with the CLI's version, so each CLI always starts the demo it was released with.

## Deploy the engine and console

```bash
npx @dylantovar/zero-trust-guard-cli deploy
```

Writes `docker-compose.zero-trust.prod.yml` (images pinned to the CLI's version) and `.env.zero-trust` (random keys, readable only by you, added to `.gitignore`). It does not run Docker. Run it again with a newer CLI to upgrade: secrets are never changed.

| Option | |
| --- | --- |
| `--redis-url <url>` | Use your app's Redis instead of the bundled one. |
| `--dry-run` | Show what would change without writing. |
| `--cwd <dir>` | Where to write the files. |

HTTPS, backups and upgrades: [deployment guide](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DEPLOY.md).

## Know when it is safe to move up

```bash
npx @dylantovar/zero-trust-guard-cli readiness --redis-url redis://localhost:6379
```

The SDK counts, per route, how many requests a stricter mode would reject, and `readiness` turns those counts into a verdict for each step:

```
  ◆ Zero-Trust Guard · readiness

  12,480 requests in the last 24 h, running in observe

   READY   rate-limit
  │ Safe to move to rate-limit: no route would have 1.0% or more of its requests limited or blocked.

   NOT YET   full
  │ Not yet: clients would be rejected on 1 route.
  │   GET /orders/:id  ███░░░░░░░   30%  3744 requests  not DPoP
```

The output is plain text without colors when `NO_COLOR` is set or when it is not a terminal; `--json` is unchanged.

| Option | Meaning |
| --- | --- |
| `--redis-url <url>` | The guard's Redis. Default `$REDIS_URL`, else `redis://localhost:6379` |
| `--prefix <prefix>` | The guard's `redis.keyPrefix`, if it has one |
| `--hours <n>` | How far back to look. Default 24, at most 720 |
| `--json` | The full report as JSON |

- **rate-limit** is judged on requests that would have been limited or blocked. **full** is judged on the share of requests to protected routes (everything not `@Public()`) that use the `DPoP` scheme, plus low trust scores on sensitive routes. A route counts as a blocker from 1% of its requests.
- The `full` verdict is an **estimate**: in `observe` and `rate-limit` tokens and proofs are not verified, so it reads the `Authorization` header only. Test your clients against `full` on a staging copy before you switch.
- Below 100 requests it says `UNKNOWN` instead of guessing.
- It needs an SDK that records readiness (0.2.0 or later). The counters live in the guard's own Redis for a week; turn them off with `readiness: false` in `ZeroTrustModule.forRoot`.

## What it does

1. Checks the project is NestJS on Express or Fastify (Nest 10, 11 or 12) and finds your package manager from its lock file. Anything else: it stops and changes nothing. On Fastify, it warns you to upgrade if the project already has an SDK older than 0.3.0.
2. Installs the SDK with that package manager (`jose` too in `full` mode). Done **first**: if it fails, the CLI writes nothing, though your package manager may already have changed `package.json` or the lock file.
3. Registers `ZeroTrustModule.forRoot(...)` in your root module by reading the code as a syntax tree, right after `ConfigModule` when you have one. If the module looks unusual (variable `imports`, spreads, comments inside an empty array, syntax errors), it **does not edit the file** and prints the snippet and where to paste it.
4. Adds the variables to `.env.example` (never duplicating) and, after you confirm, a random `ENGINE_KEY` to `.env`. It only writes the secret if `.env` is in your `.gitignore`, never prints it, and never replaces an existing value.
5. Creates `docker-compose.zero-trust.yml` with Redis, apart from your own compose file. If a compose file of your project (or of its monorepo root) already runs Redis, it creates none. If `.env.example` configures Redis with `REDIS_HOST` and no `REDIS_URL`, the generated module builds the URL from `REDIS_HOST`, `REDIS_PORT` and `REDIS_PASSWORD`.
6. Prints the next steps.

## Options

| Option | Meaning |
| --- | --- |
| `--mode observe\|rate-limit\|full` | Adoption mode. Default `observe`. `full` also wires `accessToken` from `ACCESS_TOKEN_ISSUER`, `ACCESS_TOKEN_AUDIENCE`, `ACCESS_TOKEN_JWKS_URL`, and needs `PUBLIC_ORIGIN`. |
| `--dry-run` | Show the plan and the diffs. Writes and installs nothing. |
| `-y, --yes` | Accept every confirmation. Required when there is no terminal (CI). |
| `--skip-install` | Do not run the package manager. |
| `--cwd <dir>` | Project directory. |

## Safety rules

- Safe to run twice: the second run reports "Nothing to do".
- Never overwrites a file it did not create. An existing compose file or `ENGINE_KEY` is left alone.
- Computes every change in memory first. If a file changed while you were deciding, it writes nothing and asks you to run it again.
- Exit code `0` on success or nothing to do, `1` when it stopped.

## Known limits

- Reads configuration from `process.env` with local defaults. If your project loads settings only through `ConfigService`, either keep `ConfigModule.forRoot()` before the generated module (the CLI does this) or configure the module by hand.
- The compose file written by `init` runs Redis only. Use `deploy` to run the risk engine, PostgreSQL and the console.

## Develop

```bash
pnpm --filter @dylantovar/zero-trust-guard-cli test
pnpm --filter @dylantovar/zero-trust-guard-cli build
# Real project end to end (needs network and Redis): scaffolds a Nest app, runs init,
# builds, starts it, and checks a second run changes nothing.
node packages/guard-cli/scripts/verify-external.mjs                 # observe
node packages/guard-cli/scripts/verify-external.mjs --mode full     # compile check
node packages/guard-cli/scripts/verify-external.mjs --project ../my-app   # a COPY of your project
```

## events

```bash
npx @dylantovar/zero-trust-guard-cli events --would-reject --since 6h
```

Lists the recent requests the guard stored, newest first, so you can see exactly which ones a stricter mode would reject and why. It needs `eventStream: {}` in `ZeroTrustModule.forRoot` (off by default; see the SDK README).

| Option | |
| --- | --- |
| `--would-reject` | only requests the current mode let through that a stricter mode would reject |
| `--reason <reason>` | only this reason, e.g. `invalid_dpop` |
| `--route <text>` | only routes containing this text, e.g. `"POST /orders"` |
| `--since <duration>` | how far back: `30m`, `6h`, `2d` (default `1h`) |
| `--limit <n>` | how many to show (default 50, at most 1000) |
| `--json` | print the events as JSON |
| `--redis-url`, `--prefix` | the guard's Redis and `redis.keyPrefix`, as in `readiness` |
