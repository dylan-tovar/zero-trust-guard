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
| Legitimate users affected | < 1 % | **0 %** (0/30) |
| Latency added by the guard, p95 | < 15 ms | **2.05 ms** |
| Time to block, p95 | < 2 s | **5.0 s, goal missed** |

## Why reserved scenarios

Thresholds tuned against a test will pass that test. Some scenarios were therefore kept aside, never used for tuning, and run once per version.

## The missed goal

A slower enumeration with valid reads mixed in takes longer to cross the thresholds. It was left as measured: tuning against a reserved scenario would make the result meaningless.

## A known false negative

An enumeration paced 10 seconds apart, with valid reads, [escapes detection](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/known-false-negative.md). Rules with fixed thresholds have this limit.

## Not measured

All simulated users share one IP, so blocking an address across sessions is not covered by the bench.

Full reports: [docs/bench](https://github.com/dylan-tovar/zero-trust-guard/tree/main/docs/bench).
