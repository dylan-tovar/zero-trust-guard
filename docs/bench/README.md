# purple-bench results

Local test environment, not production. Seed 20261207. Runs of 2026-12-07 unless a row says otherwise.

| File | What it is |
| --- | --- |
| [baseline.md](baseline.md) | Before tuning: the starting policy, tuning scenarios only. |
| [tuned.md](tuned.md) | After tuning, reserved scenarios included, run once. Holds the before and after table. |
| [known-false-negative.md](known-false-negative.md) | The slow enumeration, run alone. |
| [current.md](current.md) | **The current results:** a full run on 11 December with every default rule, reserved scenarios and latency included. |
| [robustness.md](robustness.md) | Later runs (11 December): 300 legitimate users, the enumeration sweep and the distributed enumeration. |
| [policy-tuned.json](policy-tuned.json) | The policy tried on the tuning scenarios, now the engine's default. `accountEnumeration` was added later and is not part of the runs above. |

## Read this with the results

- **One goal is missed.** Time to block is 4011 ms at p95 (goal: under 2000 ms), from `enumeration-reserved-mixed`: a slower pace with valid reads mixed in takes longer to cross the thresholds. It was 5011 ms before the `accountEnumeration` rule. The tuning scenarios block in about 1 s. It was not tuned further, because that would turn a reserved scenario into a tuning one.
- **`enumeration-slow` was caught in `tuned.md`.** Its pace (7 s) had been chosen for the old thresholds. It now runs 10 s apart with valid reads and escapes, as `known-false-negative.md` shows.
