Objective: purple-bench (PRD 5): measure detection, false positives and latency against this project's own demo API, and report them as JSON and Markdown.
Branch: feat/purple-bench (from main) · Delivery: reviewable work-unit commits; push and merge are the user's decision · Test runner: vitest · Status: DONE (push and merge pending the user) (authorized 2026-12-07)
Plan: /Users/dylantovar/.claude/plans/polymorphic-tumbling-bumblebee-of-7bfade0a-be97-4aa2-b7fd-93f21a1b9715.md

## Specs

- S1 (PT-01): "Cada escenario corre de forma repetible con la misma semilla". Legit traffic (30 users: "Ninguna petición rechazada ni sesión bloqueada"), stolen token ("401 inmediato"), replay ("401 por `jti` repetido"), tampered proof or context (401), burst ("Unas 120 peticiones en 4 s con una sesión válida": "429 y, si persiste, puntaje bajo y bloqueo"), enumeration (`/orders/1`, `/orders/2`…: denied by ownership, score down, block). Each scenario has an id, a seed and a stored configuration. The seed fixes schedule and choices; keys, `sid` and `jti` stay random.
- S2 (PT-02): "Un comando genera el reporte con las cinco métricas", JSON and Markdown (`pnpm bench run`). Metrics and goals: replay and stolen-token rejection 100 %; burst and enumeration detection ">= 90 % en escenarios reservados"; false positives "< 1 %"; SDK added latency p95 "< 15 ms en local"; time to block p95 "< 2 s". Report holds: SDK and engine versions, weights, thresholds, seed, mode, before/after tuning table, known false negatives, and says the results come from a test environment.
- S3 (PT-03): "Apuntar a un host no permitido aborta antes de enviar tráfico". Only the project's own demo API; no exploiting, scanning or fuzzing.
- S4 (PT-04): "El reporte muestra ambos grupos por separado": tuning and reserved scenarios. Reserved ones vary pace, volume and order and are never used to tune. A slow enumeration below the thresholds is reported as a known false negative. Order: baseline, tune with tuning only, run reserved once, report before and after.
- S5 (latency): k6 only for the p95 with and without the SDK, same route, same machine. If k6 is missing the metric is "not measured", never met.
- S6 (engine): new rate rule `rateAbuse` (events with reason `rate_limited` per session) and `eventTs` in each firing detail. Stored policies without the rule still load (rule disabled); publishing still requires it. Console lists the new rule.
- S7 (demo API): `ZERO_TRUST_DISABLED` for the latency baseline only; boot fails with it when `NODE_ENV=production`.

## Tasks

- [x] T1 [S3] package skeleton, run configuration, target allowlist — inline
- [x] T2 [S1,S2] metrics, percentiles, seeded random — inline
- [x] T3 [S1] process harness, guarded HTTP client, engine client, legit traffic — inline
- [x] T4 [S1] stolen token, replay, tamper — inline
- [x] T5 [S1,S4] burst and enumeration, tuning and reserved, time to block — inline
- [x] T6 [S5,S7] k6 latency and the demo switch (Risk item 2; own commit) — inline
- [x] T7 [S2] JSON and Markdown report, CLI — inline
- [x] T8 [S4] baseline run with the current policy — inline
- [x] T9 [S6] `rateAbuse`, `eventTs`, console (Risk item 3; own commit) — inline
- [x] T10 [S2,S4] calibrate, reserved once, before/after, defaults and docs; independent verification — inline

## Log

- L1 (2026-12-07): "ok vamos a hacer un plan para implementar el @docs/prds/PRD 5 purple-bench.md con las mejores practicas profesionales, si tienes alguna duda o pregunta lo conversamos"
- L2 (2026-12-07): user chose "Política + regla de ritmo" for tuning the engine.
- L3 (2026-12-07): "ok vamos con el hibrido" (k6 only for latency); plan approved.
- Evidence: T1 6d33715, T2 0348b9c, T3-T5 638ce0a, T6 14dd1d2 + a792fd2, T7 a792fd2, T8 d53da76, T9 and calibration in the two `feat(engine)` commits. RED observed for allowlist, metrics, report, demo switch, rateAbuse and stored-policy loading.
- Results: rejection 100 %, reserved detection 100 % (20/20), false positives 0/30, SDK latency +2.05 ms, time to block p95 5011 ms (MISSED, from enumeration-reserved-mixed; not tuned).
- Deviation: the slow enumeration was caught at 7 s; corrected to 10 s with valid reads and run alone (reserved scenarios not rerun).
- Note: `pnpm test` showed hook failures in demo-api and console once with every package in parallel; each suite alone and a forced full rerun passed.
- Independent verification: one blocker (time to block ignored runs that never blocked), fixed with a RED test; committed reports recomputed from their recorded runs (baseline now "missed", 0/20 blocked). Also fixed: k6 login failures and short samples, a k6 failure losing the report, k6 usage report, port probe on one loopback address, warning when the guard is disabled.
- Advisories left: "detected" includes a penalty only; `ZERO_TRUST_DISABLED=true` boots when NODE_ENV is unset or development; a new console against an old engine breaks the policies page (upgrade the engine first).
