---
title: Reason codes
description: Every reason a request can be rejected with.
sidebar:
  order: 2
---

A rejected request gets `{ "error": "...", "reason": "..." }`.

| Reason | Status | Meaning |
| --- | --- | --- |
| `invalid_token` | 401 | The access token is missing, invalid, expired or not bound to a key |
| `invalid_dpop` | 401 | The proof is missing or fails a check |
| `dpop_mismatch` | 401 | The proof was signed with a key other than the token's |
| `replay` | 401 | The proof was already used |
| `blocked` | 403 | The session or address is blocked |
| `low_score` | 403 | The trust score is below what the route requires |
| `rate_limited` | 429 | Too many requests |
| `redis_unavailable` | 503 | The guard cannot reach Redis |
| `engine_down` | 503 | No engine heartbeat and no score for this session |
