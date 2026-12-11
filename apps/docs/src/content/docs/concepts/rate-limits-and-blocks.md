---
title: Rate limits and blocks
description: The two rate limiters, and how sessions and addresses get blocked.
sidebar:
  order: 5
---

A **rate limit** says "slow down" (429) and clears by itself. A **block** says "no" (403) and lasts until it expires or an operator lifts it.

## Two limiters

| Limiter | Where | Default | Job |
| --- | --- | --- | --- |
| IP pre-limit | In the memory of each process | 1000 per 60 s (`limit × 10`) | Refuse a flood before spending CPU on signatures |
| Rate limit | Redis | 100 per 60 s, per session, or per IP without one | The real limit, shared by every instance |

Both use fixed windows: the count starts at the first request and resets when the window ends. A client can therefore send close to twice the limit around a reset.

### Tune the limit

100 requests per minute is a starting point, not a measured value. It suits an ordinary user, but a frontend that makes 15 calls per screen reaches it in about seven screens. Stay in `observe`, run [`readiness`](/zero-trust-guard/guides/rollout/) and adjust `rate.limit` before moving to `rate-limit`.

### Why a fixed window

A sliding window always counts "the last 60 seconds", so it has no burst at the reset. It also has to store more and makes the Redis script bigger. The fixed window needs a single counter. The limit is there to stop abuse, not to bill usage, so the imprecision matters little, and the script that runs on **every request** stays small and cheap.

The pre-limit is per process, so with four instances it is up to four times looser. That is acceptable because Redis holds the limit that counts.

## Blocks

The risk engine writes them and the guard reads them on the next request.

| Block | Happens when |
| --- | --- |
| Session | Its [trust score](/zero-trust-guard/concepts/trust-score/) falls below 20 |
| Address | At least 3 different users from it were blocked within an hour **and** they are at least half of the users seen there, or 20 of them were blocked whatever the share |

A user whose sessions are blocked 3 times within 24 hours is **restricted**: new sessions cannot score above 50 for 24 hours. This needs `full` mode, where the user is known. Restricting instead of blocking means a stolen password cannot lock its owner out.

An address is shared by a whole office, university or mobile network. Requiring several users, and a large share of them, keeps one bad user from taking everyone else down.

## Good and bad practice

| Do | Don't |
| --- | --- |
| Configure your proxy trust (`trust proxy` on Express) so `req.ip` is the client | Trust every proxy: clients could choose their own IP |
| Take the session id from the verified token | Read it from a header, cookie or body: a client can rotate it to dodge blocks |
