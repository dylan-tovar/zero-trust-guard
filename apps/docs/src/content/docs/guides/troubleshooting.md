---
title: Troubleshooting
description: Common symptoms, their cause and the fix.
sidebar:
  order: 5
---

| Symptom | Cause | Fix |
| --- | --- | --- |
| `invalid configuration` at boot | An invalid option | Follow the message. `full` needs `accessToken` and `publicOrigin` |
| `401 invalid_token` | Not the `DPoP` scheme, HS256, no `cnf.jkt`, wrong issuer, audience or key, or expired | Check the [full mode gates](/zero-trust-guard/guides/full-mode/) |
| `401 invalid_dpop` | The signed URL differs from `publicOrigin` plus the path, or the client clock is off by over 60 s | Compare them exactly |
| `401 dpop_mismatch` | The proof was signed with another key | Keep the key used at login |
| `401 replay` | A proof was sent twice, often by an HTTP retry | Sign on every attempt |
| `429` for many users at once | A proxy you do not trust, so all share one IP | Express `trust proxy`, or Fastify `trustProxy` |
| `403 low_score` or `blocked` | The engine penalized the session or address | Check the incident in the console |
| `503 engine_down` | No engine heartbeat | Start the engine, on the same Redis and prefix |
| `503 redis_unavailable` | The app cannot reach Redis | Check URL and password |
| No incidents in the console | No `riskEngine`, wrong key, different Redis, or no `sessionId` | Check in that order |
| `readiness` says `UNKNOWN` | Fewer than 100 requests, or the wrong prefix or Redis | Send traffic or fix the flags |
| `events` finds nothing | `eventStream` is off by default | Set `eventStream: {}` and restart |
