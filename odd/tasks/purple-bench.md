Objective: purple-bench (PRD 5): measure detection, false positives and latency against this project's own demo API, and report them as JSON and Markdown.
Branch: feat/purple-bench (from main) · Delivery: reviewable work-unit commits; push and merge are the user's decision · Test runner: vitest · Status: IMPLEMENTING (authorized 2026-12-07)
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

- [ ] T1 [S3] package skeleton, run configuration, target allowlist — inline
- [ ] T2 [S1,S2] metrics, percentiles, seeded random — inline
- [ ] T3 [S1] process harness, guarded HTTP client, engine client, legit traffic — inline
- [ ] T4 [S1] stolen token, replay, tamper — inline
- [ ] T5 [S1,S4] burst and enumeration, tuning and reserved, time to block — inline
- [ ] T6 [S5,S7] k6 latency and the demo switch (Risk item 2; own commit) — inline
- [ ] T7 [S2] JSON and Markdown report, CLI — inline
- [ ] T8 [S4] baseline run with the current policy — inline
- [ ] T9 [S6] `rateAbuse`, `eventTs`, console (Risk item 3; own commit) — inline
- [ ] T10 [S2,S4] calibrate, reserved once, before/after, defaults and docs; independent verification — inline

## Log

- L1 (2026-12-07): "ok vamos a hacer un plan para implementar el @docs/prds/PRD 5 purple-bench.md con las mejores practicas profesionales, si tienes alguna duda o pregunta lo conversamos"
- L2 (2026-12-07): user chose "Política + regla de ritmo" for tuning the engine.
- L3 (2026-12-07): "ok vamos con el hibrido" (k6 only for latency); plan approved.
