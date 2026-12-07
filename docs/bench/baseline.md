# purple-bench report

> Results from a local test environment against the project demo API, not from production.

Generated 2026-12-07T21:48:11.133Z.

## Metrics

| Metric | Goal | Result | Status | Sample |
| --- | --- | --- | --- | --- |
| Replay and stolen-token rejection | 100 % | 100 % | met | 40/40 attempts |
| Burst and enumeration detection | >= 90 % on reserved scenarios | n/a | not measured | 0/0 runs |
| False positives | < 1 % | 0 % | met | 0/30 users |
| Latency added by the SDK (p95) | < 15 ms locally | 2 ms | met | p95 6.09 ms with, 4.09 ms without |
| Time to block (p95) | < 2000 ms | n/a | not measured | 0 blocked runs |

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
| burst-tuning | 10 | 10 | 0 | n/a | repeatedFailures | n/a / 565 / 567 |
| enumeration-tuning | 10 | 10 | 0 | n/a | enumeration, repeatedFailures | n/a / 1822 / 1830 |

## Reserved scenarios

Not run.

## Known false negatives

Built to stay under the thresholds; they are expected to escape.

Not run.

## Configuration

| Setting | Value |
| --- | --- |
| Suite | tuning |
| Seed | 20261207 |
| SDK mode | full |
| SDK version | 0.1.0 |
| Engine version | 0.2.0 |
| k6 version | v2.4.0 |
| Machine | darwin 27.2.0, 8 x Apple M2, Node v24.18.0 |
| Latency requests per mode | 2981 |
| Engine events | {"received":3554,"invalid":0,"duplicates":0,"dropped":0,"processed":3554,"failed":0} |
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
    "enumeration": {
      "points": 30,
      "enabled": true,
      "threshold": 10,
      "windowSeconds": 60
    },
    "networkChange": {
      "points": 10,
      "enabled": true,
      "threshold": 1,
      "windowSeconds": 300
    },
    "repeatedFailures": {
      "points": 20,
      "enabled": true,
      "threshold": 10,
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
