# purple-bench

Test bench for this project's own demo API: it simulates legitimate users and five defined abuses, and measures detection, false positives, latency and time to block. It is not a pentesting tool: it does not exploit, scan or fuzz, and it refuses any target outside its allowlist.

## Run

Needs Node 24, Docker and [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (`brew install k6`).

```bash
pnpm install && pnpm build
pnpm run up             # Redis and PostgreSQL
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

`BENCH_DATABASE_URL` and `BENCH_REDIS_URL` override the `pnpm run up` defaults.

With Docker only (no Node or k6 on the machine):

```bash
docker compose run --rm --build bench          # report under bench-results/
docker compose run --rm bench --smoke
```

## Enumeration sweep

`pnpm bench sweep` (about 20 minutes, takes `--seed` and `--out`) runs one enumeration per combination of pace and share of valid reads, plus a few volumes, and writes `sweep.md` showing where the attacker stops being blocked. It measures; it never passes or fails.

## Distributed enumeration

`pnpm bench distributed` (a few minutes, takes `--seed` and `--out`) splits one enumeration of 24 orders over 1 to 6 sessions running at once, on one account or on a different account each, and writes `distributed.md` with how many orders got probed and how many sessions were blocked. All from one IP.

## Legitimate users

The full run simulates 300, in groups of 30 on fresh services (about 11 minutes): they all share one IP, and more at once would measure the per-IP limit instead of the rules. Six in ten just browse. The others also do what real people do:

| Profile | Extra behaviour |
| --- | --- |
| `double-click` | Sends every third request twice. |
| `reload` | Sends a burst of 5 to 10 requests once. |
| `foreign-link` | Opens one or two orders that are not theirs. |
| `retry` | Opens one such order and retries it twice. |

A user counts as a false positive when a request that should succeed is refused, or their session is blocked or restricted. The 404 for someone else's order does not count. If such a request is served instead, the report counts it and `--smoke` fails. `--smoke` runs one group of 30 with the same mix.

## Tuning and reserved scenarios

Calibrate with `--suite tuning` only. `src/scenarios/reserved.ts` runs at the end of a version; if one of its results informs a change, it stops being reserved and a new one is written.

Results and what they do not cover: [docs/bench](../../docs/bench/README.md).
