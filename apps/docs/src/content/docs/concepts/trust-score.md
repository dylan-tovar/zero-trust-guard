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
| `enumeration` | 8 different resources answer 403 or 404 within 60 s | 60 |
| `repeatedFailures` | 8 client errors in a row, with no success between. A client that gave up (408, 499) counts as neither | 25 |
| `rateAbuse` | The rate limit is hit 10 times within 60 s | 65 |
| `accountEnumeration` | 12 different resources answer 403 or 404 within 60 s across all sessions of one user; only sessions with 3 or more of their own lose points | 85 |
| `privilegeProbing` | 3 different resources of sensitive routes answer 403 within 60 s | 40 |
| `resourceWalk` | 30 different resources of one route template answer 2xx within 60 s | 0 (observes only) |
| `networkChange` | The session changes IP or user agent | 10 |

A resource is the path plus its query string, so `/orders?id=1` and `/orders?id=2` are two. The SDK sends the engine only a short hash of them, never the query, which may carry secrets. An SDK older than this change sends the path alone, so those requests still count as one.

The flip side: a client that keeps asking for one refused path with a query that changes on every request (a timestamp used to bypass a cache, a search term, a page number) counts as many resources, and can reach the threshold without being an attacker. If a route behaves like that, raise the thresholds or add the client's address to the allowlist.

Each rule fires **once per session and window**, so one burst costs its points once, not once per request. Server errors (5xx) are never held against the session.

## Privilege probing

A 403 on an admin route says more than a 404 on any path: the session asked for something protected. `privilegeProbing` fires when **3 different resources of routes marked sensitive** (`@MinTrustScore`) answer 403 within 60 s, and takes 40 points. On its own that lowers the score to 60 without blocking. Together with `enumeration` (60) or `replay` (50) it blocks; with `repeatedFailures` (25) alone it leaves 35, which does not.

- It only counts 403s that **your application** returns. A refusal the SDK made, such as a low score, has a reason of its own and is not counted twice.
- A 401 is not counted: that is a failed sign-in, not a probe for privileges.
- It needs an SDK that reports the route as sensitive. With an older one the rule never fires.
- A stored policy that predates the rule keeps it switched off.

## Resource walk

`enumeration` only sees refused requests. The worse case is an identifier walk that gets answers: `/orders/1`, `/orders/2`, `/orders/3`... all with 200 and someone else's data. `resourceWalk` counts the different resources a session reads under **one route template** (`/orders/:id`) and fires at 30 within 60 s.

- It takes **0 points by default**: it records the incident and leaves the score alone. A person who lists a lot reads many resources too, so set its points on the Rules page only after you have seen what your traffic looks like.
- Different route templates never add up, and the same resource asked again counts once.
- It needs the route template, so it does nothing for a request the SDK could not match to a route.
- It does not detect consecutive identifiers, and it is not configurable per route: one threshold applies to every route.
- A stored policy that predates the rule keeps it switched off.

## Enumeration across sessions

Every other rule counts per session, so an attacker could split one search over several sessions and keep each under the threshold. `accountEnumeration` adds up the refused paths of all sessions of the same user (the token's `sub`).

- A session only loses points once it has **3 refused paths of its own**. The real owner of the account, who runs into one dead link while someone else is attacking, is left alone.
- The points are taken on the session's **next refused request**. A session that already stopped asking keeps its score.
- It does not add up **different** users.

On an existing installation the rule arrives switched off: publish a policy from the console to turn it on.

## Password spraying at sign-in

A sign-in has no session, so it has no score to lower. Mark the route that checks credentials with `@LoginRoute({ account: (req) => req.body?.email })` instead of `@Public()`: it still needs no token, and the SDK reports each attempt with a hash of the account, never the account itself.

When **10 different accounts** fail to sign in from one address within 60 s (`loginSprayAccounts`, `loginSprayWindowSeconds`), the engine blocks the **address** for `ipBlockSeconds` and records why. An attempt counts as failed when the application answers with a 4xx. A 408, a 429, a 499 (the client left before the answer) and the SDK's own refusals do not count, so a stalled backend never blocks the clients that gave up on it, and an address on the allowlist is never blocked. Set `loginSprayAccounts` to `0` to switch it off; a policy stored before this check starts with it off.

An address is not always one person. An office or a mobile carrier puts many users behind one address, so if your identity provider fails and answers 401 to ten of them within a minute, the whole address is blocked for an hour. Add the addresses you know to be shared to the allowlist, or raise `loginSprayAccounts`.

It never blocks an **account**. Failing on purpose would then let an attacker lock their victims out.

The opposite shape, **credential stuffing**, is many addresses failing on one account: `loginStuffingIps` (10) different addresses within `loginStuffingWindowSeconds` (60 s). The engine only **reports** it, as a `login_stuffing` record in the [audit log](/zero-trust-guard/concepts/audit-chain/) naming a hash of the account. It has no session, address or user to hang an incident on, so it raises no incident and sends no webhook. What to do next (ask for a second factor, force a password change) is the application's call. Set `loginStuffingIps` to `0` to switch it off.

## Blocking and recovery

Below **20** the session is blocked and revoked. With the defaults, that usually takes two signals: for example enumeration (60) plus repeated failures (25) leaves 15. The exception is `accountEnumeration` (85), which blocks on its own because it already needs both the user and the session to be walking identifiers.

Without new signals a session recovers **5 points per minute**. A revoked session does not recover; an operator can release it.

## The trade-offs

- A legitimate client that retries blindly into the rate limit gets its session blocked.
- An attacker slow enough stays under the thresholds. The [benchmark](/zero-trust-guard/results/benchmark/#where-an-attacker-escapes) shows where.
- An attacker who spreads a search over several accounts, a few requests each, is not caught.

The defaults were calibrated with the project's own [test bench](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/README.md), not with production traffic. Check them against yours.
