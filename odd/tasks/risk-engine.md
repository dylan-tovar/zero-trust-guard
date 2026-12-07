Objective: implement PRD 3 (risk engine v0.2) in `apps/risk-engine`, plus the SDK NDJSON emitter (TEL-01) so the engine can be exercised end to end with the demo.
Branch: feat/risk-engine (from main) · Delivery: ask-on-risk (slices <= ~400 lines) · Test runner: vitest · Status: IMPLEMENTED (2026-12-07); independent verification of the SDK change done (one correction batch applied); native review (RDD) awaits user consent

## Specs

- S1 (RSK-01): "Un evento repetido no cambia el puntaje; una línea inválida se cuenta y se rechaza". NDJSON ingest, one JSON event per line, validated per line, dedupe by `eventId`. Auth with the engine key over internal network.
- S2 (RSK-02): "Cada regla baja el puntaje con los eventos de su escenario y guarda su motivo". Rules and initial weights (live in `policies`): replay -50, enumeration -30, repeated failures -20, network change -10. Window size and event count per rule also in `policies`.
- S3 (RSK-03): "Sin señales nuevas el puntaje sube; sin motor el heartbeat expira". Score 0-100, starts at 100, gradual recovery, `engine:heartbeat` with short TTL.
- S4 (RSK-05): "Bajo el umbral hay bloqueo en Redis y sesión revocada; una revocada no se recupera". Block threshold proposal: 20. Writes `block:sid:{sid}` (IP block only for severe cases), marks session revoked in PostgreSQL. Revocation block lasts at least the refresh token lifetime (proposal).
- S5 (AUD-01): "Alterar un registro hace fallar la verificación". `hash = SHA-256(prev_hash + contenido canónico del registro)`, ordered one-by-one writes, genesis record, last hash anchored outside PostgreSQL, verify compares chain with the anchor.
- S6 (AUD-02): "Un bloqueo envía un aviso firmado con sus reglas". Webhook with incident, session, score, rules that subtracted points, action, time; signed with a shared key (proposal); bounded retries. P1.
- S7 (TEL-01, PRD 1): "Si el motor no responde, la API sigue funcionando y las pérdidas quedan contadas". SDK emits authenticated NDJSON with a bounded buffer and a lost-events counter. Additive change to the published SDK.
- S8 (plan decisions): all window state in Redis with atomic Lua (engine stateless, restart-safe); engine owns its event schema (SDK does not import `contracts`); engine writes keys the SDK already reads (`block:sid:`, `block:ip:`, `score:sid:`, `engine:heartbeat`) honoring `REDIS_KEY_PREFIX`; Postgres schema `engine`, hand-written SQL migrations with checksum (as demo-api); audit anchor = append-only file on a separate volume in v0.2, behind a port so S3 object lock can come later; initial rule windows/thresholds conservative, calibrated later with purple-bench; no ML, no UI, no console API (PRD 4).

## Tasks

- [x] T1 [S8] scaffold apps/risk-engine: Nest, typed config, /health, Dockerfile, compose `full` profile, Redis + Postgres connections, migrations runner — route TBD — inline — done
- [x] T2 [S2,S4,S5] migrations: policies, sessions, incidents, audit_log + initial versioned policy — inline — done
- [x] T3 [S1] ingest: POST /v1/events NDJSON, engine-key auth (constant time), per-line validation, invalid/lost counters, eventId dedupe (SET NX + TTL), 202 + background processing — inline — done
- [x] T4 [S2,S3] rules + score: pure domain (replay, enumeration, repeated failures, network change), Lua windows in Redis, reason log per rule, gradual recovery — inline — done
- [x] T5 [S3,S4] enforcement: write score/block keys, revoke session in Postgres (irreversible), heartbeat — inline — done
- [x] T6 [S5] audit chain: single writer (advisory lock), genesis, canonical serialization, anchor port + file adapter, verify command — inline — done
- [x] T7 [S6] webhook: HMAC signature, bounded retries; e2e of engine against real Redis + Postgres — inline — done
- [x] T8 [S7] SDK emitter (TEL-01): extend event (eventId, status, route template, latencyMs, jkt, userAgent), NDJSON batcher with bounded buffer and loss counter, additive options; wire demo-api; e2e demo -> engine -> block seen by SDK — inline — done

## Open items (from the PRD, resolved as proposals in S8)

- Anchor location: file on separate volume now, S3 later.
- Initial window sizes and event counts: conservative values in `policies`.
- Memory vs Redis: all Redis.

## Log

- L1 (2026-12-07): "vamos a hacer un plan para implementar el @docs/prds/PRD 3 Motor de riesgo y auditoría.md con las mejores practicas profesionales, si tienes alguna duda o pregunta lo conversamos"
- L2 (2026-12-07): "sí, incluí el emisor del SDK como slice 8"
- L3 (2026-12-07): "si arranca vamos a implementar todo". Route: all tasks inline (no parallel independent units; each slice builds on the previous one).
- T1+T2 share one commit: the image cannot boot without at least one migration file, so the compose service would be broken in a T1-only commit.
- Local note: `docker compose --profile full` failed Postgres auth with the developer's own `.env` (password differs from the volume); it boots with the compose defaults, which CI uses.
- T3 decisions: queue is bounded, in memory, sharded by session (ordering per session) and all-or-nothing per batch (503 + `dropped` counter when full); not durable by design since the SDK emitter is best effort. Event ids and session ids are restricted to `[A-Za-z0-9_.-]` so they cannot forge Redis keys.
- T4 decisions: rules are pure functions over a `RuleSignals` port (Redis adapter + in-memory fake for unit tests). Each rule fires at most once per window (cooldown claim), so a burst costs its points once. Server errors (5xx) neither count nor break a failure streak. Score changes go through one Lua step per session (penalize/recover) so concurrent instances cannot lose updates. IP blocks need `ipBlockSessions` distinct blocked sessions from that IP in the window (NAT protection).
- Order change: T6 (audit chain) goes before T5 (enforcement) because enforcement records its actions in the audit log inside the same transaction.
- T6 decisions: `append` takes a transaction-scoped advisory lock and writes inside the caller's transaction, so a record exists iff the audited change committed. Hashed content is normalized to what jsonb returns. The anchor is an append-only file (fsynced, mode 600) behind an `AuditAnchor` port; the verifier detects altered/deleted/reordered records and, through the anchor, a chain recomputed in full and records cut from the end. Records written after the last anchor are not covered (threat model: someone with database access but not the anchor volume). `pnpm audit:verify` exits 1 on failure.
- T5 decisions: Redis acts first (score + block in one Lua step), PostgreSQL follows (session revoked + incident + audit in one transaction). A block that could not be recorded stays in `engine:pending:blocks` and is retried at boot and every 30 s, idempotently. When a session is blocked, its incident lists every rule that ever took points. The heartbeat starts only after policy load and genesis, and is deleted on a clean stop. Allowlisted IPs and sessions without `sid` are never scored. Block notifications go through a `BlockNotifier` port (no-op until T7).
- T7 decisions: the alert is signed over `<timestamp>.<body>` (HMAC-SHA256) and carries one delivery id across retries; delivery is background (a slow receiver never slows scoring) with limited retries (network/timeout/408/429/5xx), redirects are not followed, a final failure goes to the audit log. `AppModule` is now built by `buildAppModule()` so tests can boot several engines (ConfigModule validates the environment when it is called).
- T8 decisions: events are emitted as the response closes (Express) so they carry the status the client received and the latency; the SDK itself never answers 404, so the enumeration rule depends on this. Additive change: optional fields on `GuardEventRecord`, optional `close()` on `EventSink`, a custom `eventSink` still replaces everything, `riskEngine` with empty values (what the CLI template writes when env vars are unset) means no engine. Buffer 1000, oldest dropped and counted, backoff up to 30 s, 401/413/415 are refused-for-good, 503/429/408/network are retried.
- Evidence (real stack, `docker compose --profile full`): attacker login with DPoP, 40 requests to other users' orders (404) -> score 50 (enumeration + repeatedFailures), `POST /transfers` (min 70) answered 403 `low_score`, `GET /products` (min 30) still 200; incident and audit rows written; heartbeat alive.
- Risk: item 3 (the guard's event emission is shared by every sink consumer: timing moved to response close on Node servers, optional fields added). Per-commit native assessment was not run for T1-T7 as they landed; see Review below.
- Verification (independent verifier, S7 + 5 probes): all PASS except B1 - a client that aborted before the guard finished closed the response before the `close` listener was registered, so its event was lost (baseline 400/400, change 336/400). Fixed: if `res.destroyed`/`res.closed` the event is sent at once with 499; repro now 400/400. Advisory fixed: a custom sink whose `close` is sync or throws no longer skips `redis.quit()`. Regression tests added in guard.spec and build-event-sink.spec. Advisory left: a custom sink now receives the record at response close (documented in the SDK README).
