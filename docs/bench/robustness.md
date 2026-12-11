# purple-bench robustness runs

> Results from a local test environment against the project demo API, not from production.

Runs of 2026-12-11, seed 20261207, default policy.

## Legitimate users, 300

From `pnpm bench run --suite tuning --skip-latency`.

### Legitimate traffic

300 users, 5636 requests, 0 users affected. Refusals: {}.

Requests for another user's order that were served: 0.

| Profile | Users | Affected |
| --- | --- | --- |
| normal | 180 | 0 |
| double-click | 30 | 0 |
| reload | 30 | 0 |
| foreign-link | 30 | 0 |
| retry | 30 | 0 |

## Enumeration sweep

From `pnpm bench sweep`, with the `accountEnumeration` rule. One run per variant.

8 of 20 variants were never blocked.

"blocked at N": the session was blocked after N answered requests. "detected only": an incident, but no block. "escaped": neither.

### Pace and valid reads (24 requests)

| One request every | no valid reads | 1 in 4 valid | 1 in 2 valid |
| --- | --- | --- | --- |
| 0.25 s | blocked at 9 | blocked at 17 | detected only |
| 1 s | blocked at 9 | blocked at 15 | blocked at 20 |
| 3 s | blocked at 9 | blocked at 15 | blocked at 23 |
| 7 s | blocked at 9 | escaped | escaped |
| 10 s | detected only | escaped | escaped |

### Volume (one request every 0.25 s, no valid reads)

| Requests | Result |
| --- | --- |
| 6 | escaped |
| 8 | detected only |
| 10 | blocked at 9 |
| 12 | blocked at 9 |
| 16 | blocked at 9 |

## Distributed enumeration

From `pnpm bench distributed`: 24 orders of other users split over sessions that run at once, all from one IP. Each cell: orders probed, and sessions the bench saw blocked.

### Without the `accountEnumeration` rule

| Sessions | Orders each | One account | A different account each |
| --- | --- | --- | --- |
| 1 | 24 | 8 of 24, 1 of 1 blocked | same as one account |
| 2 | 12 | 16 of 24, 2 of 2 blocked | 16 of 24, 2 of 2 blocked |
| 3 | 8 | 24 of 24, 0 of 3 blocked | 24 of 24, 0 of 3 blocked |
| 4 | 6 | 24 of 24, 0 of 4 blocked | 24 of 24, 0 of 4 blocked |
| 6 | 4 | 24 of 24, 0 of 6 blocked | 24 of 24, 0 of 6 blocked |

### With it

| Sessions | Orders each | One account | A different account each |
| --- | --- | --- | --- |
| 1 | 24 | 8 of 24, 1 of 1 blocked | same as one account |
| 2 | 12 | 16 of 24, 2 of 2 blocked | 16 of 24, 2 of 2 blocked |
| 3 | 8 | 20 of 24, 1 of 3 blocked | 24 of 24, 0 of 3 blocked |
| 4 | 6 | 18 of 24, 3 of 4 blocked | 24 of 24, 0 of 4 blocked |
| 6 | 4 | 24 of 24, 0 of 6 blocked | 24 of 24, 0 of 6 blocked |

With six sessions on one account the rule fired on all six, but each had finished sending before its block took effect.
