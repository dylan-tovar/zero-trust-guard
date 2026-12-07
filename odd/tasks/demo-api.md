Objective: implement PRD 2 (demo API v0.1) in `apps/demo-api`, consuming the SDK as a package.
Branch: feat/demo-api (from main) · Delivery: ask-on-risk (slices <= ~400 lines) · Test runner: vitest · Plan: ~/.claude/plans (demo-api)

## Specs

- S1 (API-01): "Un login sin prueba DPoP falla; con prueba válida el token lleva la huella de la clave". `POST /auth/login` exige prueba DPoP; emite access y refresh token. Claims: `sub`, `sid`, `iss`, `aud`, `exp` (propuesta: 5 minutos), `cnf.jkt`.
- S2 (API-02): "Un usuario no puede leer el pedido de otro ni transferir desde otra cuenta". Rutas: `GET /health` (`@Public()`, sin puntaje), `GET /products` (`@MinTrustScore(30)`), `GET /orders/:id` (`@MinTrustScore(50)`, solo el dueño), `POST /transfers` (`@MinTrustScore(70)`, solo desde cuentas propias). Los identificadores de `/orders/:id` son secuenciales a propósito.
- S3 (API-03): "El refresh anterior deja de servir; usarlo desde otra clave falla". `POST /auth/refresh` rota el refresh token y lo liga a la misma clave. "Reutilizar uno ya rotado revoca la sesión (propuesta)".
- S4 (API-04): "Dos ejecuciones producen los mismos datos". Semilla con valor fijo: 30 usuarios legítimos y 1 cuenta del atacante con credenciales válidas; varios pedidos por usuario con identificadores secuenciales globales; una cuenta por usuario con saldo ficticio. Datos en PostgreSQL, esquema aparte del motor.
- S5 (API-05): "La demo importa `guard-sdk` igual que cualquier tercero". Only the published package surface, never SDK source.
- S6 (plan decisions): `pg` + SQL by hand; access token 5 min; refresh 7 days (hash stored); refresh family id == `sid`; non-owned order -> 404; SDK per-IP limit instead of throttler; bcrypt; nestjs-standards layout (typed config, global filter, Winston, ValidationPipe).

## Tasks

- [x] T1 [S6] core config/filter/logging + pg pool + migrations — inline — done
- [x] T2 [S4] deterministic seed — inline — done
- [x] T3 [S1] login — inline — done
- [x] T4 [S3] refresh rotation + reuse detection — inline — done
- [x] T5 [S2] products + orders ownership — inline — done
- [x] T6 [S2] transfers with row locks — inline — done
- [x] T7 [S5,S1-S4] full-mode wiring, e2e, README — inline — done

## Log

- L1 (2026-12-06): "ok vamos a implementar el @docs/prds/PRD 2 API demo.md . hagamos un plan con las mejores practicas profesionales . esta api demo es para probar el cli que hicimos, correcto? revisa @"docs/PRD global Zero-Trust Guard.md"  tambien"
- L2: user asked which data layer is the best professional practice for their portfolio; recommended `pg` + SQL, plan approved.
- L3: all tasks inline (sequential and dependent; no Writer trigger).
- L4: password hashing is `scrypt` (node:crypto), not bcrypt: pnpm blocks bcrypt's native build. Recorded in docs/DECISIONS.md.
- L5: the access token's `cnf.jkt` is read back from the token the SDK just issued (no SDK change needed). `ValidationPipe` moved to `APP_PIPE`: the T3 e2e showed that pipes set in `main.ts` do not exist when the app is booted from `AppModule`. Key material: `ACCESS_TOKEN_PRIVATE_JWK`, throwaway key outside production, `pnpm keys:generate`.
- L6: refresh decisions: reuse revokes the family and is returned as a value so the revocation commits; a refresh from another key answers `dpop_mismatch` and consumes nothing (a stolen refresh token is useless without the key; revoking there would let a thief kill the owner's session). Concurrent double-submit counts as reuse (documented trade-off, no grace window).
- L7: independent verifier on T3+T4 (item 2) found one real race (a reuse revocation could miss a token inserted by a concurrent rotation) plus advisories. One correction batch applied: advisory lock per session (`lockFamily`), reuse only revokes when the proof's key matches (consistent with L6), dummy hash built at boot, scrypt parameter caps on verify, ROLLBACK failure no longer masks the original error. Not applied: validating the proof before hashing in login (bounded by the SDK per-IP limit; order kept so credentials are checked before a token is minted). Regression test: 8 rounds of reuse racing a rotation always end fully revoked.
- L8: the SDK guard attaches no claims to the request, so the demo has its own `AccessTokenGuard` (signature, iss, aud, exp) and `@CurrentUser()`; ownership never depends on the SDK mode. Orders filter by owner in SQL; foreign and missing both answer 404.
- L9: transfers lock both accounts `ORDER BY id FOR UPDATE` inside one transaction; foreign or missing source -> 404 `account_not_found`; insufficient funds -> 422. E2E covers opposite-direction bursts (no deadlock, total conserved) and an overspend burst (exactly the affordable ones succeed). Run 4 times with no flake.
- L10: T7 needed `ZeroTrustModule.forRootAsync` in the SDK (separate commit 90beb0d). Demo runs `full` with `fail-open` until the engine exists. Found while wiring: shared Redis counters across test files caused 429s -> `REDIS_KEY_PREFIX`. Manual run against a real server: login, products, own order 200, foreign/missing 404, stolen token (Bearer / other key) 401, refresh 200, reuse -> `refresh_reuse`, newest token dead. A refresh proof must carry no `ath` (documented).
