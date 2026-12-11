# purple-bench report

> Results from a local test environment against the project demo API, not from production.

Generated 2026-12-11T14:31:13.836Z.

## Metrics

| Metric | Goal | Result | Status | Sample |
| --- | --- | --- | --- | --- |
| Replay and stolen-token rejection | 100 % | 100 % | met | 40/40 attempts |
| Burst and enumeration detection | >= 90 % on reserved scenarios | 100 % | met | 20/20 runs |
| False positives | < 1 % | 0 % | met | 0/300 users |
| Latency added by the SDK (p95) | < 15 ms locally | 2.2 ms | met | p95 6.4 ms with, 4.2 ms without |
| Time to block (p95) | < 2000 ms | 4011 ms | missed | 40/40 runs blocked |

## Legitimate traffic

300 users, 5636 requests, 0 users affected. Refusals: {}.

Requests for another user's order that were served: 0.

| Profile | Users | Affected |
| --- | --- | --- |
| normal | 180 | 0 |
| double-click | 30 | 0 |
| reload | 30 | 0 |
| foreign-link | 30 | 0 |
| retry | 30 | 0 |

## Rejection scenarios

| Scenario | Attempts | Rejected as expected | Answers |
| --- | --- | --- | --- |
| stolen-token | 30 | 30 | {"401 invalid_dpop":10,"401 invalid_token":10,"401 dpop_mismatch":10} |
| replay | 10 | 10 | {"401 replay":10} |
| tamper | 30 | 30 | {"401 invalid_dpop":30} |

## Tuning scenarios

| Scenario | Runs | Failed requests | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-tuning | 10 | 0 | 10 | 10 | 703 | rateAbuse, repeatedFailures | 239 / 609 / 612 |
| enumeration-tuning | 10 | 0 | 10 | 10 | 1013 | enumeration, repeatedFailures | 711 / 896 / 904 |

## Reserved scenarios

| Scenario | Runs | Failed requests | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- | --- |
| burst-reserved-waves | 10 | 0 | 10 | 10 | 1296 | rateAbuse, repeatedFailures | 206 / 360 / 363 |
| enumeration-reserved-mixed | 10 | 0 | 10 | 10 | 4012 | accountEnumeration, enumeration | 2259 / 2852 / 2863 |

## Known false negatives

Built to stay under the thresholds; they are expected to escape.

| Scenario | Runs | Failed requests | Detected | Blocked | p95 to block (ms) | Rules | Median ms: event / evaluation / incident |
| --- | --- | --- | --- | --- | --- | --- | --- |
| enumeration-slow | 1 | 0 | 0 | 0 | n/a | none | n/a / n/a / n/a |

## Configuration

| Setting | Value |
| --- | --- |
| Suite | all |
| Seed | 20261207 |
| SDK mode | full |
| SDK version | 0.5.0 |
| Engine version | 0.2.0 |
| k6 version | v2.4.0 |
| Machine | darwin 27.2.0, 8 x Apple M2, Node v24.18.0 |
| Latency requests per mode | 2983 |
| Engine events | {"received":8620,"invalid":0,"duplicates":0,"dropped":0,"processed":8620,"failed":0} |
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
    },
    "accountEnumeration": {
      "points": 85,
      "enabled": true,
      "threshold": 12,
      "windowSeconds": 60
    }
  },
  "thresholds": {
    "ipBlockMinShare": 50,
    "ipBlockMaxAccounts": 20,
    "userBlockSessions": 3,
    "userBlockWindowSeconds": 86400,
    "userRestrictedScore": 50,
    "userRestrictedSeconds": 86400,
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
- All simulated users share one IP, and every run (and every group of legitimate users) starts from clean Redis state, so cross-run IP blocks are not measured.
- The attacks were written by the same project as the rules; only the reserved scenarios say something about unseen variants.
