---
title: Redis keys
description: The keys the guard and the engine share.
sidebar:
  order: 5
---

All keys start with your `keyPrefix`. This is the contract between the engine, which writes, and the guard, which reads.

| Key | Written by | Meaning |
| --- | --- | --- |
| `block:ip:{ip}` | Engine | This address is blocked |
| `block:sid:{sid}` | Engine | This session is blocked |
| `score:sid:{sid}` | Engine | The session's trust score |
| `restrict:sub:{sub}` | Engine | Highest score this user's sessions may have |
| `engine:heartbeat` | Engine | The engine is alive |
| `rate:sid:{sid}`, `rate:ip:{ip}` | Guard | Rate limit counters |
| `jti:{jkt}:{jti}` | Guard | A proof already used |
| `events` | Guard | Event stream, when turned on |

Other `engine:*` keys are the engine's internal state.
