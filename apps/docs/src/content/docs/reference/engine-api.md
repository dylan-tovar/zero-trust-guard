---
title: Engine API
description: The HTTP endpoints of the risk engine.
sidebar:
  order: 6
---

Two APIs with **two different keys**. The SDK's key lives inside your application, so if it leaks it must not be able to lift blocks.

## For the SDK (`ENGINE_KEY`)

| Endpoint | |
| --- | --- |
| `POST /v1/events` | Batch of events as NDJSON |
| `GET /v1/stats` | Counters |
| `GET /health` | No key needed |

## For the console (`CONSOLE_KEY`)

| Endpoint | |
| --- | --- |
| `GET /internal/incidents` | Incidents and the rules that fired |
| `GET`, `POST /internal/blocks` | List or create blocks |
| `DELETE /internal/blocks/:kind/:value` | Lift a block or restriction |
| `GET`, `POST`, `DELETE /internal/allowlist` | Trusted addresses |
| `GET`, `POST /internal/policies` | Scoring policy versions |
| `GET /internal/audit`, `POST /internal/audit/verify` | Read and verify the audit log |

Every write needs an `operator` and a `reason`, and is audited. Keep this API off the Internet.

Request and response details: [engine README](https://github.com/dylan-tovar/zero-trust-guard/blob/main/apps/risk-engine/README.md).
