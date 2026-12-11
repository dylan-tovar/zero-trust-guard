---
title: One atomic step in Redis
description: Why the stateful checks run as a single Lua script.
sidebar:
  order: 2
---

Blocks, replay, rate limit and score are checked by one Lua script (`adapters/guard-script.ts`).

## The problem it solves

Done as separate commands, replay protection has a race:

1. Request A asks "was this `jti` used?" and hears no.
2. A copy, request B, asks the same and also hears no.
3. Both write it. Both pass.

Redis runs a script without interleaving other commands, so check and write cannot be split.

## What it does, in order

1. Is the address blocked?
2. Is the session blocked?
3. Was this proof already used?
4. Count the request. Over the limit?
5. Remember the proof.
6. Read the score, the engine's heartbeat and any account restriction.

It stops at the first refusal.

## The cost

The keys it touches would land on different nodes in Redis Cluster, so **only a single Redis instance is supported**.
