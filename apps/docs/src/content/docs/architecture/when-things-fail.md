---
title: When things fail
description: What happens when Redis or the risk engine is unavailable.
sidebar:
  order: 3
---

Every security layer must answer one question in advance: if it cannot check, does it let the request through (**fail open**) or refuse it (**fail closed**)? Open favours availability, closed favours safety.

With the default, `onEngineDown: 'fail-closed-sensitive'`:

| Route | Redis down | Risk engine down |
| --- | --- | --- |
| `@Public()` | Passes, flagged `degraded` | Passes |
| No decorator | 503 `redis_unavailable` | Passes |
| `@MinTrustScore(n)` | 503 `redis_unavailable` | 503 `engine_down`, if the session has no stored score |

`observe` never rejects. `rate-limit` does not use the score, so the engine being down does not affect it.

With `onEngineDown: 'fail-open'`, requests pass in both cases and are flagged `degraded`.

## How the guard knows the engine is down

The engine writes a heartbeat key in Redis. A session with no score counts as 100 **only while that heartbeat is alive**. Without it, "no score" could simply mean nobody is watching.

A restricted account keeps its cap even then: if the cap is too low for the route, the request is refused.

:::caution
Without the risk engine there is no heartbeat, so the default answers 503 on every route with a minimum score. Use `fail-open` until you run it.
:::
