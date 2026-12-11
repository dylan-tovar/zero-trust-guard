---
title: Trust score
description: How the risk engine turns behaviour into a number, and what each route requires.
sidebar:
  order: 6
---

Every session starts at **100**. Suspicious behaviour takes points away, quiet time gives them back, and each route says how much it needs.

```ts
@MinTrustScore(70)
@Post('transfers')
transfer() {}
```

A session at 50 can still read, but cannot transfer. That is the point of a score over a yes-or-no: the response is proportional to the risk of the action.

## Why rules and not machine learning

An anomaly detector learns what normal traffic looks like and flags what deviates. It can catch attacks nobody foresaw. This project uses fixed rules instead, for two reasons:

- **There is no production traffic to train on.** A model is only as good as the data it learned from.
- **A block has to be explainable.** An operator needs to see why a session was blocked to decide whether to lift it. A rule says it exactly: "8 different paths refused in 60 seconds".

The price: someone who knows the thresholds can stay under them.

## Default rules

| Rule | Fires when | Points |
| --- | --- | --- |
| `replay` | A proof is reused | 50 |
| `enumeration` | 8 different paths answer 403 or 404 within 60 s | 60 |
| `repeatedFailures` | 8 client errors in a row, with no success between | 25 |
| `rateAbuse` | The rate limit is hit 10 times within 60 s | 65 |
| `accountEnumeration` | 12 different paths answer 403 or 404 within 60 s across all sessions of one user; only sessions with 3 or more of their own lose points | 85 |
| `networkChange` | The session changes IP or user agent | 10 |

Each rule fires **once per session and window**, so one burst costs its points once, not once per request. Server errors (5xx) are never held against the session.

## Blocking and recovery

Below **20** the session is blocked and revoked. With the defaults, that takes two signals: for example enumeration (60) plus repeated failures (25) leaves 15. A single signal only lowers the score.

Without new signals a session recovers **5 points per minute**. A revoked session does not recover; an operator can release it.

## The trade-offs

- A legitimate client that retries blindly into the rate limit gets its session blocked.
- An attacker slow enough stays under the thresholds. There is a [documented case](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/known-false-negative.md).

The defaults were calibrated with the project's own [test bench](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/README.md), not with production traffic. Check them against yours.
