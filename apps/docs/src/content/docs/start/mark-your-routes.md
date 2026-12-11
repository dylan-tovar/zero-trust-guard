---
title: Mark your routes
description: Tell the guard which routes are public and which are sensitive.
sidebar:
  order: 5
---

```ts
import { MinTrustScore, Public } from '@dylantovar/zero-trust-guard';

@Public()                    // no credentials needed, still rate limited and blockable
@Post('login') login() {}

@Get('products') list() {}   // no decorator: low risk

@MinTrustScore(70)           // sensitive: needs a trust score of 70 or more
@Post('transfers') transfer() {}
```

## How to choose

| Question | Mark it |
| --- | --- |
| Must someone without a token reach it? | `@Public()` |
| Would abuse move money, expose personal data or change credentials? | `@MinTrustScore(n)` |
| Anything else | Nothing |

The more damage a route can do, the higher the number. With the [default rules](/zero-trust-guard/concepts/trust-score/), a session that was caught enumerating sits at 40, so it can no longer reach a route that asks for 70.

:::caution
`@Public()` does not mean unprotected, and no decorator does not replace authorization: your controller must still check who owns the resource.
:::

Next: [move up one mode at a time](/zero-trust-guard/guides/rollout/).
