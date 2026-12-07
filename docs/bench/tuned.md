# purple-bench report

> Results from a local test environment against the project demo API, not from production.

Generated 2026-12-07T22:02:47.315Z.

## Metrics

| Metric | Goal | Result | Status | Sample |
| --- | --- | --- | --- | --- |
| Replay and stolen-token rejection | 100 % | 100 % | met | 40/40 attempts |
| Burst and enumeration detection | >= 90 % on reserved scenarios | 100 % | met | 20/20 runs |
| False positives | < 1 % | 0 % | met | 0/30 users |
| Latency added by the SDK (p95) | < 15 ms locally | 2.05 ms | met | p95 6.39 ms with, 4.34 ms without |
| Time to block (p95) | < 2000 ms | 5011 ms | missed | 40/40 runs blocked |

## Legitimate traffic

30 users, 513 requests, 0 users affected. Refusals: {}.

## Rejection scenarios

| Scenario | Attempts | Rejected as expected | Answers |
| --- | --- | --- | --- |
| stolen-token | 30 | 30 | {"401 invalid_dpop":10,"401 invalid_token":10,"401 dpop_mismatch":10} |
| replay | 10 | 10 | {"401 replay":10} |
| tamper | 30 | 30 | {"401 invalid_dpop":30} |

## Tuning scenarios

| Scenario | Runs | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- |
| burst-tuning | 10 | 10 | 10 | 636 | rateAbuse, repeatedFailures | 239 / 554 / 556 |
| enumeration-tuning | 10 | 10 | 10 | 1009 | enumeration, repeatedFailures | 709 / 867 / 873 |

## Reserved scenarios

| Scenario | Runs | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- |
| burst-reserved-waves | 10 | 10 | 10 | 1263 | rateAbuse, repeatedFailures | 205 / 323 / 324 |
| enumeration-reserved-mixed | 10 | 10 | 10 | 5013 | enumeration, repeatedFailures | 2260 / 2823 / 2830 |

## Known false negatives

Built to stay under the thresholds; they are expected to escape.

| Scenario | Runs | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- |
| enumeration-slow | 1 | 1 | 1 | 56019 | enumeration, repeatedFailures | 49013 / 49917 / 49953 |

## Before and after

Baseline of 2026-12-07T21:48:11.133Z, policy v1: `{"rules":{"replay":{"points":50,"enabled":true,"threshold":1,"windowSeconds":60},"enumeration":{"points":30,"enabled":true,"threshold":10,"windowSeconds":60},"networkChange":{"points":10,"enabled":true,"threshold":1,"windowSeconds":300},"repeatedFailures":{"points":20,"enabled":true,"threshold":10,"windowSeconds":60}},"thresholds":{"blockBelow":20,"ipBlockSeconds":3600,"recoveryPoints":5,"ipBlockSessions":3,"scoreTtlSeconds":604800,"dedupeTtlSeconds":3600,"ipBlockWindowSeconds":3600,"revocationBlockSeconds":604800,"recoveryIntervalSeconds":60}}`

| Metric | Before | After |
| --- | --- | --- |
| Replay and stolen-token rejection | 100 % | 100 % |
| Burst and enumeration detection | n/a | 100 % |
| False positives | 0 % | 0 % |
| Latency added by the SDK (p95) | 2 ms | 2.05 ms |
| Time to block (p95) | n/a | 5011 ms |

| Scenario | Before | After |
| --- | --- | --- |
| burst-tuning | 10/10 detected, 0 blocked | 10/10 detected, 10 blocked |
| enumeration-tuning | 10/10 detected, 0 blocked | 10/10 detected, 10 blocked |
| burst-reserved-waves | not run | 10/10 detected, 10 blocked |
| enumeration-reserved-mixed | not run | 10/10 detected, 10 blocked |
| enumeration-slow | not run | 1/1 detected, 1 blocked |

## Configuration

| Setting | Value |
| --- | --- |
| Suite | all |
| Seed | 20261207 |
| SDK mode | full |
| SDK version | 0.1.0 |
| Engine version | 0.2.0 |
| k6 version | v2.4.0 |
| Machine | darwin 27.2.0, 8 x Apple M2, Node v24.18.0 |
| Latency requests per mode | 2979 |
| Engine events | {"received":3460,"invalid":0,"duplicates":0,"dropped":0,"processed":3460,"failed":0} |
| Policy version | 1 |

```json
{
  "rules": {
    "replay": {
      "points": 50,
      "enabled": true,
      "threshold": 1,
      "windowSeconds": 60
    },
    "rateAbuse": {
      "points": 65,
      "enabled": true,
      "threshold": 10,
      "windowSeconds": 60
    },
    "enumeration": {
      "points": 60,
      "enabled": true,
      "threshold": 8,
      "windowSeconds": 60
    },
    "networkChange": {
      "points": 10,
      "enabled": true,
      "threshold": 1,
      "windowSeconds": 300
    },
    "repeatedFailures": {
      "points": 25,
      "enabled": true,
      "threshold": 8,
      "windowSeconds": 60
    }
  },
  "thresholds": {
    "blockBelow": 20,
    "ipBlockSeconds": 3600,
    "recoveryPoints": 5,
    "ipBlockSessions": 3,
    "scoreTtlSeconds": 604800,
    "dedupeTtlSeconds": 3600,
    "ipBlockWindowSeconds": 3600,
    "revocationBlockSeconds": 604800,
    "recoveryIntervalSeconds": 60
  },
  "allowlist": {
    "ips": []
  }
}
```

## Limits of these results

- The seed fixes the schedule and the choices; keys, session ids and proof ids are random.
- All simulated users share one IP, and every run starts from clean Redis state, so cross-run IP blocks are not measured.
- The attacks were written by the same project as the rules; only the reserved scenarios say something about unseen variants.
