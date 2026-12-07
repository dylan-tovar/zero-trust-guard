Objective: implement PRD 1 (guard-sdk v0.1) — docs/prds/PRD 1 SDK guard-sdk.md. guard-cli is out of scope here (own plan after the SDK works).
Branch: feat/phase-1-sdk · Delivery: ask-on-risk (slices ≤ ~400 lines) · Test runner: vitest (guard-sdk), Redis integration via `docker compose up -d redis`

## Specs

- S1 (SDK-01): "Una API de ejemplo lo registra solo con la configuración y los decoradores" — `ZeroTrustModule`, `ZeroTrustGuard`, `@MinTrustScore()`, `@Public()`, typed config.
- S2 (SDK-02): "Un token vencido, de otro emisor o sin `cnf.jkt` devuelve 401" (`invalid_token`).
- S3 (SDK-03): "Firma alterada, `htm`, `htu`, `iat` u `ath` incorrectos devuelven 401" (`invalid_dpop`; `dpop_mismatch` for jkt != cnf.jkt). typ `dpop+jwt`, alg default ES256, iat ±60 s, `htu` = publicOrigin + path without query/fragment, `ath` = SHA-256 base64url of the access token.
- S4 (SDK-04): "El reenvío de una prueba usada devuelve 401; una prueba inválida no crea claves en Redis" (`replay`; jti key `jti:{jkt}:{jti}`, TTL 150 s).
- S5 (SDK-05): "Una ráfaga concurrente supera el límite exactamente una vez por petición; un replay no consume cuota" (Lua atomic; 429 `rate_limited`; 403 `blocked`).
- S6 (SDK-06): "En `observe` ninguna petición se rechaza y los eventos marcan `would_reject`"; modes `observe`, `rate-limit`, `full` per the PRD behavior matrix.
- S7 (SDK-07): "Detrás de un proxy la validación de `htu` usa el origen configurado"; `sessionId`, sensitive routes, `onEngineDown` policy (Redis down: sensitive 503, public allow+log; engine without heartbeat: sensitive 503). Absent score = 100 only if heartbeat alive; 403 `low_score`.
- S8 (SDK-08): "Se instala y funciona en `observe` en un proyecto NestJS externo a la demo" (NestJS on Express).
- S9 (TOK-01, P1): "Un cliente de ejemplo hace login y llama a una ruta protegida en modo `full`".
- S10: Package: compiled JS + `.d.ts`, `exports`, `main`, `types`, `files`, version `0.1.0`; `jose` for crypto, Redis client, `@nestjs/*` peer. Never log tokens.

Decisions: ioredis; single issuer with key-set verification; modes `observe|rate-limit|full`; SDK owns its event types in v0.1 (contracts shipping still open).

## Tasks

- [x] T1 [S1,S7,S10] options, validation, reasons, decorators — inline — done (8886a7f)
- [x] T2 [S2] access-token verifier — inline — done
- [x] T3 [S3] DPoP verifier — inline — done
- [x] T4 [S4,S5] Redis store + Lua + integration tests — inline — done
- [x] T5 [S6,S7] pipeline, modes, failure matrix — inline — done
- [x] T6 [S1,S6] Nest guard wiring, responses, event sink port — inline — done
- [x] T7 [S8,S10] demo e2e + packaging — inline — done
- [x] T8 [S9] TOK-01 token issuer + client lib (P1) — inline — done

## Log

- L1 (2026-12-06): "vamos a hacer un plan con las mejores practicas posibles para implementar el @docs/prds/PRD 1 SDK guard-sdk.md" — plan approved; implementation authorized by plan approval.
- L2: all tasks routed inline (no Writer trigger: slices are sequential and dependent).
- L3 (2026-12-06): user: "si tienes alguna pregunta que hacer hazlas, lo necesario para hacer algo sumamente profesional y de calidad" → asked how a route is "sensitive"; answer: by `@MinTrustScore(n>0)` (recorded in docs/DECISIONS.md).
- L4: found while writing e2e: with a fail-fast Redis client (no offline queue) the first requests after boot got `redis_unavailable`. Fixed with a bounded `waitUntilReady` in the module factory (+ integration test).
- L5: closing evidence — build, lint OK; unit 131, demo e2e 19, Redis integration 15 all pass; publint and attw clean; packed tarball installed and loaded in an external scratch project with Nest 11.
- Commits: T1 fcdaa20, T2 36797fd, T3 e515fca, T4 1d66d26, T5 bc9a2a1, T6 7f128d1, T7 07ff715+b9c8007, T8 7748e01.
- Open: SDK-08 "proyecto NestJS externo" real project (PRD open question); guard-cli (own plan); TEL-01 NDJSON emitter and RSK-04 refinements (v0.2).
