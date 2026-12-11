---
title: The life of a request
description: The ordered checks every request goes through, and why in that order.
sidebar:
  order: 1
---

The whole decision lives in one place: `packages/guard-sdk/src/domain/pipeline.ts`.

```mermaid
flowchart TD
    A[Request] --> B{IP pre-limit<br/>in memory}
    B --> C{"Token and DPoP proof<br/>(full mode, non-public)"}
    C --> D{Redis, one atomic step<br/>blocks, replay, rate limit}
    D --> E{"Trust score<br/>(sensitive routes)"}
    E --> F[Your controller]
    B -- too many --> X[Rejected]
    C -- invalid --> X
    D -- refused --> X
    E -- too low --> X
```

## Cheapest first

| Step | Cost | Why here |
| --- | --- | --- |
| 1. IP pre-limit | A map lookup | A flood is refused before any cryptography |
| 2. Token and proof | Signature checks, no network | Invalid requests never create keys in Redis |
| 3. Redis | One round trip | Everything stateful at once |
| 4. Score | None, it came back in step 3 | Only matters on sensitive routes |

## One pipeline, three modes

The modes do not use different code. Every failed check goes through the same function, which either **rejects** or only **records** it as `would_reject`.

| Check | `observe` | `rate-limit` | `full` |
| --- | --- | --- | --- |
| Rate limits and blocks | records | enforces | enforces |
| Token, proof, replay | skipped | skipped | enforces |
| Trust score | records | skipped | enforces |

This is what makes gradual adoption honest: what `observe` records comes from the same logic that will later reject.
