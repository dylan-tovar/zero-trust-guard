---
title: Threat model
description: Which attacks the guard stops, which it only detects, and which it does not cover.
sidebar:
  order: 1
---

A security tool is only useful if you know where it stops. Read this before you rely on it.

## The question behind it

A normal API asks "is this token valid?". Zero trust asks, on **every request**, "is the sender still someone I should trust to do *this*?". A valid token is one input, not the answer.

## What it addresses

For the two OWASP Top 10 categories it speaks to, A01 and A07, see [OWASP coverage](/zero-trust-guard/concepts/owasp-coverage/).

| Attack | Defence | Needs |
| --- | --- | --- |
| A stolen access token used from another machine | The token is bound to a key the thief does not have ([DPoP](/zero-trust-guard/concepts/dpop/)) | `full` mode |
| A captured request sent again | Each proof is accepted once ([replay](/zero-trust-guard/concepts/replay/)) | `full` mode |
| Request floods from one session or address | [Rate limits](/zero-trust-guard/concepts/rate-limits-and-blocks/) | `rate-limit` or `full` |
| Walking through identifiers to find other people's data | The session [loses trust](/zero-trust-guard/concepts/trust-score/) and is blocked | `full` mode and the risk engine |
| Someone editing the record of what was blocked | A [hash chain](/zero-trust-guard/concepts/audit-chain/) makes the change visible | The risk engine |

## What it does not address

| Not covered | Why |
| --- | --- |
| XSS or a compromised device | The attacker can sign valid proofs with the victim's key |
| Authorization | Each controller must still check who owns the resource |
| GraphQL, WebSockets and other non-HTTP transports | The guard lets them through unchecked |
| A search spread over many accounts | Rules count per session and per user, never across users. [Measured](/zero-trust-guard/results/benchmark/#split-across-sessions-and-accounts) |
| Volumetric denial of service | The request has already reached your server. Use a CDN or WAF |
| A modified or already compromised server | The guard runs inside it |

## Detection is not prevention

Signatures and replay checks **prevent**: the bad request never reaches your code. Scoring **detects**: it needs to see some bad requests before it can block, so an attacker gets a few through, and a patient one may stay under the thresholds. See the [rules and their limits](/zero-trust-guard/concepts/trust-score/).
