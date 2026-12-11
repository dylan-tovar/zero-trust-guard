---
title: Benchmark
description: What was measured, including the goal that was missed.
sidebar:
  order: 1
---

Measured with the project's `purple-bench` on a laptop (Apple M2) against the demo API. **These are local results, not production figures.**

| Metric | Goal | Result |
| --- | --- | --- |
| Replay and stolen-token rejection | 100 % | **100 %** (40/40) |
| Burst and enumeration detection, reserved scenarios | ≥ 90 % | **100 %** (20/20) |
| Legitimate users affected | < 1 % | **0 %** (0/300) |
| Latency added by the guard, p95 | < 15 ms | **2.2 ms** |
| Time to block, p95 | < 2 s | **4.0 s, goal missed** |

All rows come from [one full run](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/current.md) on 11 December 2026. Before the `accountEnumeration` rule, time to block was 5.0 s.

## Legitimate users

300 simulated users, and not all of them well behaved: four in ten also double click, reload in a burst, follow a link to someone else's order, or retry it. None was refused anything they should have received, and no request for another user's order was served.

## Why reserved scenarios

Thresholds tuned against a test will pass that test. Some scenarios were therefore kept aside, never used for tuning, and run once per version.

## The missed goal

A slower enumeration with valid reads mixed in takes longer to cross the thresholds. It was left as measured: tuning against a reserved scenario would make the result meaningless.

## Where an attacker escapes

One enumeration of 24 requests per combination of pace and share of reads of the attacker's own orders, which is how an attacker hides among normal traffic.

| One request every | Only other users' orders | 1 in 4 their own | 1 in 2 their own |
| --- | --- | --- | --- |
| 0.25 s | blocked at request 9 | blocked at 17 | detected, not blocked |
| 1 s | blocked at 9 | blocked at 15 | blocked at 20 |
| 3 s | blocked at 9 | blocked at 15 | blocked at 23 |
| 7 s | blocked at 9 | **escapes** | **escapes** |
| 10 s | detected, not blocked | **escapes** | **escapes** |

Going slow and mixing in legitimate reads beats fixed thresholds.

## Split across sessions and accounts

24 orders of other users, divided among sessions that run at the same time. "Before" is without the `accountEnumeration` rule.

| Sessions | Before: orders probed, sessions blocked | Now, one account | Now, a different account each |
| --- | --- | --- | --- |
| 1 | 8, 1 of 1 | 8, 1 of 1 | (same as one account) |
| 2 | 16, 2 of 2 | 16, 2 of 2 | 16, 2 of 2 |
| 3 | 24, none | 20, 1 of 3 | 24, none |
| 4 | 24, none | 18, 3 of 4 | 24, none |
| 6 | 24, none | 24, none in time | 24, none |

With six sessions on one account the rule fires on all six, but each had only four requests to send and finished before the block arrived: the engine scores after the response, not before it. With different accounts, four or more sessions raise no incident at all.

## Not measured

All simulated traffic comes from one IP, so an attacker who rotates addresses is not covered. Each variant in the two tables above ran once.

Full reports: [docs/bench](https://github.com/dylan-tovar/zero-trust-guard/tree/main/docs/bench). Run them yourself with the commands in the [bench README](https://github.com/dylan-tovar/zero-trust-guard/blob/main/packages/purple-bench/README.md).
