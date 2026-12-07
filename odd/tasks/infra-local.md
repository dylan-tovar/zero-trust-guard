Objective: PRD 6 part 1: the whole stack with one local command, a staged CI with scans, and npm publishing prepared. No AWS.
Branch: feat/infra-local (from main) · Delivery: one commit per block; push, merge, tags and publishing are the user's decision · Test runner: vitest · Status: VERIFIED, CI green on GitHub (authorized 2026-12-07)
Plan: polymorphic-tumbling-bumblebee (Claude plan, approved 2026-12-07)

## Specs

- S1 (INF-03): "`docker compose up` deja el sistema listo para `purple-bench`". All services start without a profile; the demo fills an empty database on start; `docker compose run --rm bench` runs the bench with Docker only.
- S2 (P1): "Una corrida reducida de `purple-bench` en CI como control de regresión". `pnpm bench run --smoke`: tuning scenarios, few repetitions, no k6, non-zero exit when rejection < 100 %, any false positive, or any tuning run unblocked. No time or latency thresholds; reserved scenarios never run.
- S3 (INF-02, no AWS): stages lint, tests, images, security (dependency audit, image vulnerabilities HIGH/CRITICAL with a fix, secrets, Dockerfile config), bench smoke. Actions pinned by SHA, least privilege, Dependabot.
- S4: MIT license, publish metadata, release workflow on `v*` tags with npm trusted publishing and manual approval, package contents checked in CI. Nothing is published or tagged by the assistant.
- Out of scope (part 2): Terraform, budget, IaC scan, AWS OIDC, CloudWatch alarms.

## Tasks

- [x] T1 [S1] compose, seed `--if-empty`, bench image — inline — 9b80a64
- [x] T2 [S2] smoke run and gate — inline — b4838f0
- [x] T3 [S3] staged CI, scans, Dependabot (Risk item 5) — inline — 47fd341, eeac6ab
- [x] T4 [S4] license, release workflow, pack check (Risk item 5) — inline — 9360d63
- [x] T5 [all] docs and independent verification — inline — 47fd341, 4926630

## Log

- L1 (2026-12-07): "ok vamos a hacer un plan para el PRD 6"
- L2 (2026-12-07): "no voy a correr nada en aws." / "creo que no deberia hacerlo aun hasta probar todo"
- L3 (2026-12-07): "si, arma el plan de la parte 1"; license chosen: MIT.
- L4: no separate seed service: `up --wait` handles one-shot containers badly, so demo-api seeds with `--if-empty` on start. RED then GREEN for that and for the smoke gate.
- L5: observed locally: isolated stack healthy and seeded (31 users), second up keeps data; bench in Docker passes, and exits 1 with a non-blocking policy; images clean of HIGH/CRITICAL after removing package managers; build, lint, package check and external CLI check pass. Under load average 35-40 some database tests timed out at 5 s (demo-api timeouts raised; risk-engine passed alone on rerun).
- L6: independent verifier: S2-S4 pass, S1 blocker (bench report not writable on Linux) fixed in 4926630, not run on a Linux host.
- L7 (2026-12-07): native review approved; "si, arregla esos dos y haz push": env files kept out of images, ports on loopback. CI run 47945902551 green (lint, security, test, bench, images).
- Next: merge to main (user decision), then the manual steps in docs/RELEASING.md. Open advisory: no test for the seed argument guard.
