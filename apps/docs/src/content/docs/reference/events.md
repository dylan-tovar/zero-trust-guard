---
title: Events
description: What the guard reports for every request.
sidebar:
  order: 4
---

One record per request, accepted or rejected. It never contains tokens or proofs.

| Field | Meaning |
| --- | --- |
| `ts` | ISO 8601 time |
| `mode` | Mode in force |
| `method`, `path`, `route` | The request. `path` has no query; `route` is the template, such as `/orders/:id` |
| `decision`, `reason` | `allow` or `reject`, and why |
| `would_reject`, `would_reject_reason` | A check failed that this mode does not enforce |
| `degraded` | Allowed only because the policy is to fail open |
| `route_kind` | `public`, `low-risk` or `sensitive` |
| `sid`, `sub`, `ip`, `userAgent` | Who. `sub` only in `full` mode |
| `jkt` | Thumbprint of the key, when the proof was valid |
| `auth_scheme` | `dpop`, `bearer`, `none` or `other` |
| `status`, `latencyMs` | The response (Express and Fastify) |
| `eventId`, `sdkVersion` | For deduplication and debugging |

## Your own receiver

```ts
const sink: EventSink = {
  emit(event) {
    // send it somewhere; never throw into the request path
  },
};

ZeroTrustModule.forRoot({ redis, eventSink: sink });
```

Setting `eventSink` replaces the default, so events no longer reach the risk engine.
