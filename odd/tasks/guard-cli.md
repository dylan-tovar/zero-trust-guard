Objective: implement the `guard-cli` package (PRD 1, CLI section) — `@dylantovar/zero-trust-guard-cli`, command `init`.
Branch: feat/guard-cli (from feat/phase-1-sdk) · Delivery: ask-on-risk (slices ≤ ~400 lines) · Test runner: vitest · Plan: ~/.claude/plans (guard-cli)

## Specs

- S1 (CLI-01): "En una carpeta sin `@nestjs/core` aborta con un mensaje claro y sin cambios". Detects NestJS on Express and the package manager by its lock file.
- S2 (CLI-02): "Tras `init`, el `package.json` del proyecto lista el SDK". Installs with the detected manager.
- S3 (CLI-03): "El proyecto compila y arranca; con un `AppModule` inusual no se modifica y se imprime el fragmento". Registers `ZeroTrustModule.forRoot(...)` in `observe` by syntax tree (ts-morph), never regex.
- S4 (CLI-04): "Una segunda ejecución no duplica ninguna variable". Variables in `.env.example`; random `ENGINE_KEY` in `.env` with confirmation, only if `.env` is in `.gitignore`.
- S5 (CLI-05): "`docker compose -f docker-compose.zero-trust.yml up` levanta los servicios que existan en esa versión" (Redis only in v0.1), separate file.
- S6 (CLI-06): "La segunda ejecución no cambia nada y `--dry-run` no escribe archivos". Idempotent, confirmation, never overwrites; `--yes` accepts without asking.
- S7 (CLI-07): "En ambos el proyecto compila y responde en modo `observe` tras `init`" (demo and an external NestJS project).
- S8: default mode `observe`; `--mode observe|rate-limit|full`. `full` generates `accessToken` from env vars (`ACCESS_TOKEN_ISSUER`, `ACCESS_TOKEN_AUDIENCE`, `ACCESS_TOKEN_JWKS_URL`) and `publicOrigin`, and installs `jose`.
- S9 (plan decisions): install first, edits after; all contents computed in memory before any write; no TTY and no `--yes` → abort; hidden `--sdk-spec <spec>`; stack mirrors nestjs-auth-kit (commander, EJS, chalk; @inquirer/prompts; node:fs/promises).

## Tasks

- [x] T1 [S1,S8,S9] scaffold, detect, action model, flags — inline — done
- [x] T2 [S4] env + gitignore guard — inline — done
- [x] T3 [S5] compose template — inline — done
- [x] T4 [S3] AppModule patcher — inline — done
- [x] T5 [S2,S6] orchestrator: preview, confirm, apply, install-first, dry-run — inline — done
- [x] T6 [S7] real-project verification script, README, packaging, CI — inline — done

## Log

- L1 (2026-12-06): "vamos a hacer el plan para crear el guard-cli, antes de pasar al prd2" — plan approved.
- L2: `--mode full` fully supported (user answered "Genera config completa (Recomendado)").
- L3: all tasks inline (sequential, dependent; no Writer trigger).
- L4: closing evidence — build, lint OK; CLI unit/integration 101, SDK 132, demo e2e 20, Redis int 15. `scripts/verify-external.mjs` passed on a project scaffolded by the Nest CLI: dry-run writes nothing, `init --yes` installs the packed SDK, `npm run build` passes, the app starts and answers 200 with "loaded in observe mode", the second run changes nothing. `--mode full` compile-checked the same way. publint clean.
- L5: SDK hardening found while planning full mode: empty `accessToken.issuer/audience` now rejected at boot (4753a79).
- Commits: T1 cca9aea, T2 0df16b9, T3 62730c6, T4 34d4c68 (+SDK 4753a79), T5 9512c50, T6 see git log.
- Open: run the script with `--project <copy of a real project of the user>`; publishing both packages to npm (user's call); SDK `forRootAsync` follow-up; PRD 1 open question about the external project is answered only with a Nest-CLI scaffold so far.
