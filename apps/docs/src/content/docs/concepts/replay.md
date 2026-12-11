---
title: Replay protection
description: Why a valid proof is accepted only once.
sidebar:
  order: 4
---

A signature proves who made a request. It does not prove the request is **new**. Someone who captures a request, token and proof included, could send it again.

## Two limits that work together

| Limit | Default | Covers |
| --- | --- | --- |
| Time window on `iat` | ±60 seconds | A proof older than this is refused outright |
| Memory of used `jti` | 150 seconds | A proof inside the window is accepted only once |

The memory must outlast the window. If a `jti` were forgotten while its proof was still fresh, it could be used again.

The 60 seconds are a starting point, not a measured value: enough for a client whose clock drifts a little, short enough that a captured proof does not live long. Change it with `dpop.iatToleranceSeconds`, and keep `dpop.jtiTtlSeconds` at least twice as long.

## The order matters

The `jti` is written to Redis only **after** the signature and every other field pass. Invalid requests therefore cannot fill Redis with keys.

Checking and writing happen in [one atomic step](/zero-trust-guard/architecture/atomic-redis-step/), so two copies of the same request arriving together cannot both pass.

Replay protection runs in `full` mode only, because the other modes do not require a proof.
