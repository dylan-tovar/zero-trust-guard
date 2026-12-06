Objective: implement PRD 0 (monorepo skeleton, Compose, CI) — docs/prds/PRD 0 Estructura del monorepo y arranque.md
Branch: feat/phase-0 · Delivery: ask-on-risk · Test runner: jest (demo-api, from Nest CLI)

## Specs

- S1: pnpm workspace with `packages/*` and `apps/*`; root `turbo.json`, `tsconfig.base.json` (`strict: true`), private root `package.json` delegating to Turborepo.
- S2: `packages/contracts` (`@dylantovar/contracts`, private) with a first type: the NDJSON event.
- S3: `packages/guard-sdk` (`@dylantovar/zero-trust-guard`) with an empty module exporting `ZeroTrustModule` and `ZeroTrustGuard`.
- S4: `packages/purple-bench` (`purple-bench`, private) with provisional `"start": "echo pendiente"`.
- S5: `apps/demo-api` created with Nest CLI, linked to the SDK via `workspace:*`, starts with the SDK loaded in `observe` mode and answers `/health`.
- S6: `docker-compose.yml` with `redis` (6379) and `postgres` (5432); `full` profile for the apps. `.env.example` documents the variables; `.env` is never committed.
- S7: GitHub Actions workflow: install, build, test, lint.
- S8: Acceptance: "`pnpm install && pnpm build && pnpm test` pasa desde la raíz." / "La demo arranca y responde `/health` con el SDK cargado." / "`docker compose up -d redis postgres` deja ambos servicios sanos." / "El pipeline de CI queda en verde."

Assumption: npm scope is `@dylantovar` (user decision, L2).

## Tasks

- [x] T1 [S1,S4] root config + fix misplaced package.json files — inline  — done
- [x] T2 [S2,S3] contracts + guard-sdk skeleton — inline  — done
- [x] T3 [S5] demo-api with SDK in observe mode + /health test — inline  — done
- [x] T4 [S6] docker-compose + .env.example — inline  — done
- [x] T5 [S7] CI workflow — inline  — done

## Log

- L1 (2026-12-05): "ayudame a implementar el @docs/prds/PRD 0 Estructura del monorepo y arranque.md"
- L2 (2026-12-05): scope → "@dylantovar si. ya tengo una libreria publicada bajo ese npm"
- L3: found `contracts` and `purple-bench` package.json inside `src/` (invisible to pnpm); moving them to the package root.
- L4: Nest CLI scaffolds Nest 12 (ESM, Vitest, oxlint); SDK peer range widened to ^12; removed @nestjs/observe and @nestjs/mau. See docs/DECISIONS.md.
- L5: `.env*` writes and the combined compose-up command were denied by permissions; Compose now uses dev defaults so `.env` is optional.
- L6 evidence: `pnpm install --frozen-lockfile && pnpm build && pnpm lint && pnpm test` green (demo unit + e2e: 1+1 passed); `node dist/main.js` → `/health` 200 with "loaded in observe mode"; `docker build` of demo-api OK and container `/health` 200; `docker compose config` OK.
- Pending: `docker compose up -d --wait redis postgres` not run locally (user to run); CI not yet run (needs push); tag `phase-0` after CI is green.
