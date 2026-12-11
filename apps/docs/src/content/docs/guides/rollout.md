---
title: Roll out safely
description: Move from observe to full without refusing legitimate users.
sidebar:
  order: 1
---

Turning on strict security all at once is how you take your own API down. Move one mode at a time.

| Step | Mode | Clients change? |
| --- | --- | --- |
| 1 | `observe` | No |
| 2 | `rate-limit` | No |
| 3 | `full` | **Yes** |

## Do not guess, measure

The guard counts what each stricter mode would refuse.

```bash
npx @dylantovar/zero-trust-guard-cli readiness
```

It says, per step, whether it is safe and which routes block it. `UNKNOWN` means there is not enough data yet. Never read it as safe.

To see the exact requests, set `eventStream: {}` in the options, then:

```bash
npx @dylantovar/zero-trust-guard-cli events --would-reject
```

## Before `rate-limit`

If you are behind a proxy, configure proxy trust first. Otherwise every user shares one IP and they hit the limit together.

## Before `full`

Deploy clients that already send proofs while the server is still in `rate-limit`, which ignores them. Then switch the server. Keep the previous mode as your rollback.

Next: [enforce full mode](/zero-trust-guard/guides/full-mode/).
