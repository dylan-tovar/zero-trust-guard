# purple-bench

Test bench for this project's own demo API: it simulates legitimate users and five defined abuses, and measures detection, false positives, latency and time to block. It is not a pentesting tool: it does not exploit, scan or fuzz, and it refuses any target outside its allowlist.

## Run

Needs Node 24, Docker and [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`brew install k6`).

```bash
pnpm install && pnpm build
pnpm up                 # Redis and PostgreSQL
pnpm bench run          # report.json and report.md under bench-results/
```

Ports 3100 and 4100 must be free: the bench starts its own demo API and risk engine there. It creates a temporary database and drops it when it ends.

| Option | Effect |
| --- | --- |
| `--suite tuning\|reserved\|known\|all` | Which abuse scenarios run. Default `all`. |
| `--seed <n>` | Same seed, same schedule and choices. |
| `--policy <file>` | Publishes a policy before measuring. |
| `--baseline <report.json>` | Adds a before and after table. |
| `--out <dir>` | Where the report goes. |
| `--skip-latency` | Skips k6. |
| `--smoke` | Short regression check, as CI runs it: tuning only, no k6, exit code 1 if a rejection, a block or the false positives fail. |

`pnpm bench memory` is a separate pass or fail check: one user who keeps logging in again ends up restricted, and three bad users do not lock out the seven who share their address.

`BENCH_DATABASE_URL` and `BENCH_REDIS_URL` override the `pnpm up` defaults.

With Docker only (no Node or k6 on the machine):

```bash
docker compose run --rm --build bench          # report under bench-results/
docker compose run --rm bench --smoke
```

## Tuning and reserved scenarios

Calibrate with `--suite tuning` only. `src/scenarios/reserved.ts` runs at the end of a version; if one of its results informs a change, it stops being reserved and a new one is written.

Results and what they do not cover: [docs/bench](../../docs/bench/README.md).
