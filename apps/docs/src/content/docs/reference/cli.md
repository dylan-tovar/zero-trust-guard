---
title: CLI
description: Commands and flags of the Zero-Trust Guard CLI.
sidebar:
  order: 3
---

Run it with `npx @dylantovar/zero-trust-guard-cli <command>`.

## `init`

Installs the SDK, registers the module and generates the environment variables and a Redis Compose file.

| Flag | Default | |
| --- | --- | --- |
| `--mode <mode>` | `observe` | Adoption mode |
| `--dry-run` | off | Show changes, write nothing |
| `-y, --yes` | off | Accept every confirmation |
| `--skip-install` | off | Do not run the package manager |
| `--cwd <dir>` | current | Project directory |

## `readiness`

Says whether it is safe to move to the next mode.

| Flag | Default | |
| --- | --- | --- |
| `--redis-url <url>` | `$REDIS_URL`, else `redis://localhost:6379` | The guard's Redis |
| `--prefix <prefix>` | empty | The guard's `redis.keyPrefix` |
| `--hours <n>` | `24` | How far back to look |
| `--json` | off | JSON output |

## `events`

Lists recent requests. Needs `eventStream` turned on.

| Flag | Default | |
| --- | --- | --- |
| `--redis-url <url>`, `--prefix <prefix>` | as above | |
| `--since <duration>` | `1h` | `30m`, `6h`, `2d` |
| `--would-reject` | off | Only what a stricter mode would reject |
| `--reason <reason>` | all | One [reason code](/zero-trust-guard/reference/reason-codes/) |
| `--route <text>` | all | Routes containing this text |
| `--limit <n>` | `50` | How many to show |
| `--json` | off | JSON output |

## `deploy`

Writes a production Compose file and secrets for the engine and console. Run it again to upgrade.

| Flag | |
| --- | --- |
| `--redis-url <url>` | Use your app's Redis |
| `--dry-run` | Show changes, write nothing |
| `--cwd <dir>` | Where to write the files |

## `demo`

Starts the whole demo from prebuilt images. `--no-open` skips opening the browser. `demo down` stops it, and `demo down --wipe` also erases its data.
