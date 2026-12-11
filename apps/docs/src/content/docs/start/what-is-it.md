---
title: What is Zero-Trust Guard?
description: The problem it solves, what it checks and what it does not cover.
sidebar:
  order: 1
---

With a plain `Bearer` token, whoever holds the token can use it. Zero-Trust Guard checks every request to your NestJS API, so that holding a token is no longer enough.

## What it checks

| Check | Question it answers |
| --- | --- |
| Access token and DPoP proof | Does the sender hold the private key the token is bound to? |
| Anti-replay | Has this exact proof been used before? |
| Rate limits | Is this session or address sending too much? |
| Blocks | Was this session or address already refused? |
| Trust score | Is this session trusted enough for this route? |

## Adopt it in steps

| Mode | What it rejects | Do your clients change? |
| --- | --- | --- |
| `observe` | Nothing. It records what it would reject | No |
| `rate-limit` | Excess traffic, blocked callers, and non-public routes while Redis is down | No |
| `full` | All of the above, plus unbound tokens, replays and low scores | Yes |

## What it does not cover

| Not covered | Why |
| --- | --- |
| XSS or a compromised device | The attacker can sign valid proofs with the victim's key |
| Authorization | Each controller must still check who owns the resource |
| GraphQL and WebSockets | The guard lets them through unchecked |
| DDoS, or replacing a WAF | The request has already reached your server |
| Redis Cluster | A single Redis instance only |

:::caution
This is an early-stage project (0.x) maintained by one person, and it has not had an external security audit.
:::
