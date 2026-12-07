Objective: PRD 6 part 1: the whole stack with one local command, a staged CI with scans, and npm publishing prepared. No AWS.
Branch: feat/infra-local (from main) · Delivery: one commit per block; push, merge, tags and publishing are the user's decision · Test runner: vitest · Status: IMPLEMENTING (authorized 2026-12-07)
Plan: polymorphic-tumbling-bumblebee (Claude plan, approved 2026-12-07)

## Specs

- S1 (INF-03): "`docker compose up` deja el sistema listo para `purple-bench`". All services start without a profile; a one-shot seed fills the demo only when empty; `docker compose run --rm bench` runs the bench with Docker only.
- S2 (P1): "Una corrida reducida de `purple-bench` en CI como control de regresión". `pnpm bench run --smoke`: tuning scenarios, few repetitions, no k6, non-zero exit when rejection < 100 %, any false positive, or any tuning run unblocked. No time or latency thresholds; reserved scenarios never run.
- S3 (INF-02, no AWS): stages lint, tests, images, security (dependency audit, image vulnerabilities HIGH/CRITICAL with a fix, secrets, Dockerfile config), bench smoke. Actions pinned by SHA, least privilege, Dependabot.
- S4: MIT license, publish metadata, release workflow on `v*` tags with npm trusted publishing and manual approval, package contents checked in CI. Nothing is published or tagged by the assistant.
- Out of scope (part 2): Terraform, budget, IaC scan, AWS OIDC, CloudWatch alarms.

## Tasks

- [ ] T1 [S1] compose, seed `--if-empty`, bench image — inline
- [ ] T2 [S2] smoke run and gate — inline
- [ ] T3 [S3] staged CI, scans, Dependabot (Risk item 5) — inline
- [ ] T4 [S4] license, release workflow, pack check (Risk item 5) — inline
- [ ] T5 [all] docs and independent verification — inline

## Log

- L1 (2026-12-07): "ok vamos a hacer un plan para el PRD 6"
- L2 (2026-12-07): "no voy a correr nada en aws." / "creo que no deberia hacerlo aun hasta probar todo"
- L3 (2026-12-07): "si, arma el plan de la parte 1"; license chosen: MIT.
