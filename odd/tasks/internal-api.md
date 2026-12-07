Objective: ENG-01 (PRD 4, v0.3): the risk engine's internal API under `/internal/*`, authenticated with its own service key, so the console (next step) has something to talk to.
Branch: feat/internal-api (from feat/risk-engine) · Delivery: ask-on-risk (slices <= ~400 lines) · Test runner: vitest · Status: IMPLEMENTED (2026-12-07); independently verified (no blockers; advisories fixed)
Plan: /Users/dylantovar/.claude/plans/s-arma-el-plan-velvety-honey-of-3e434b24-f373-4cc2-9e64-c170e31e6b8e.md

## Specs

- S1 (ENG-01): "Una llamada sin clave de servicio devuelve 401; cada escritura exige operador y motivo". Own `CONSOLE_KEY`, different from `ENGINE_KEY`; without it nobody authenticates. Writes carry `operator` (1-64) and `reason` (1-500); invalid -> 400.
- S2 (CON-01): "Un incidente real aparece con las reglas que restaron puntos". `GET /internal/incidents` (filters sid, ip, action, from, to; keyset pagination) and `/:id`.
- S3 (CON-02): "Tras desbloquear, la siguiente petición de esa sesión no recibe 403 por bloqueo". `GET/POST /internal/blocks`, `DELETE /internal/blocks/:tipo/:valor`. User decision: unblocking a revoked session = release with audit (Redis block removed, score back to 100, `sessions.status = released`, revocation history kept).
- S4 (CON-03): "Una IP permitida no se bloquea; una IP bloqueada a mano sí". `GET/POST/DELETE /internal/allowlist` (policy versions).
- S5 (CON-04): "Editar crea una versión nueva y el motor la usa". `GET/POST /internal/policies` with `baseVersion` (409 when stale).
- S6 (CON-05): "Con un registro alterado a mano, la verificación falla y lo indica". `GET /internal/audit`, `POST /internal/audit/verify`.
- S7 (AUD-01): every write is audited with operator, reason and result, in the same transaction as the change.

## Tasks

- [x] T1 [S1,S2] CONSOLE_KEY, shared bearer check, write-intent validator, internal module, incidents read — inline — done
- [x] T2 [S3,S7] blocks: migration 002, release, manual block, endpoints (own commit: Risk item 1 + 2) — inline — done
- [x] T3 [S4,S5,S7] allowlist and policies endpoints — inline — done
- [x] T4 [S6,S7] audit read and verify, e2e with the real SDK, docs — inline — done

## Log

- L1 (2026-12-07): "sí, arma el plan de ENG-01" (plan approved via ExitPlanMode; user chose "Liberar con auditoría" for revoked sessions).
- T1 decisions: `CONSOLE_KEY` is optional; without it every internal call is 401 (the checker has no key to match). The bearer check moved to `core/auth/bearer-key.ts` and both guards use it (the SDK's behavior is unchanged: its int specs still pass). Query parameters are validated by small readers (repeated params become arrays in Express and are refused); incidents page by keyset (`before`) with limit+1 to know if there is a next page. Risk: item 2 (new authentication guard on administrative routes; the shared bearer helper also backs the SDK's ingest guard).
- T2 decisions: `sessions.status` gains `released` (revocation history kept; `active` stays unreachable; a released session that offends again is revoked again). Releasing a session also clears its rule windows and cooldowns in Redis and any pending (unrecorded) block, otherwise a first re-offense inside a cooldown goes unpunished and `reconcile()` would revoke it again. Manual blocks set the engine's `revoked` flag so the engine does not score them. Every block (engine or manual) gets a row in `engine.blocks` with its expiry; pending blocks written before this migration (no `expiresAt`) fall back to the default revocation seconds. Operator actions are audited with actor `operator:<name>`. DELETE answers 404 when there is nothing to lift (a repeat is not silently OK).
- T2 verification: 98 int tests, 103 unit; the real SDK sees the unblock (blocked -> 404 from the handler) and a re-offense blocks again. Risk: item 1 (migration changes `sessions` constraints and trigger, a persisted format) and item 2 (administrative routes that lift security blocks).
- T3 decisions: allowlist changes are policy versions (author = operator, `policies.reason`), published under the policy advisory lock inside the audited transaction, so two simultaneous changes cannot both win (one gets 409 `stale_policy` with the active version). `POST /internal/policies` needs `baseVersion`; the allowlist endpoints read the active version under the same lock instead. The instance that serves the write refreshes its policy at once; others pick it up within 30 s. `validatePolicyContent` now requires real IP addresses in the allowlist. Allowing an address does not lift a block already in force on it (that is an unblock).
- T3 verification: 111 int tests; a stricter `blockBelow` is used by the engine with no restart.
- T4 decisions: verifying answers 200 with `ok:false` when the chain breaks (the check ran); the verification is itself recorded after the fact, whatever it found; one verification at a time (409) because it reads the whole chain. The e2e with the real SDK lives in `internal-blocks.int-spec.ts` (CON-02, CON-03) and the policy test shows the engine using a new version without restart (CON-04).
- Risk (feature): item 2 (new administrative authentication) and item 1 (migration 002 changes `sessions`). Independent verifier to run on the whole feature.
- Verification (independent verifier, 7 probes): no blockers. Fixed in one batch: concurrent manual blocks of one target created duplicate active rows and audit records (now serialized with an advisory lock and rechecked inside the transaction); unknown keys inside a policy were persisted (now refused with 400); a NUL byte in a filter caused a 500 (now 400). Left as advisories: IPs are keyed as written (no IPv6 normalization), `kind[]=ip` style array filters are read as no filter, a manual block whose audit insert fails leaves the Redis block until the call is repeated (documented, repeat succeeds), Node keeps only the first Authorization header.
