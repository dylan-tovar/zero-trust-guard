Objective: the console (PRD 4): a Next.js app where operators see incidents and blocks, unblock, allow, edit policies and verify the audit chain, through the risk engine's `/internal/*` API.
Branch: feat/console (from feat/internal-api) · Delivery: ask-on-risk (slices <= ~400 lines) · Test runner: vitest · Status: IMPLEMENTING (authorized 2026-12-07)
Plan: /Users/dylantovar/.claude/plans/s-arma-el-plan-velvety-honey-of-3e434b24-f373-4cc2-9e64-c170e31e6b8e.md

## Specs

- S1 (CON-06): "Sin sesión no se ve nada; cada acción aparece en la auditoría con su operador". Own authentication (user's choice: own operators, several, username + password), HttpOnly SameSite cookie sessions, CSRF on every action, login attempt limit, private network (deployment, PRD 6), every action audited by the engine with the session's operator.
- S2 (CON-01): "Un incidente real aparece con las reglas que restaron puntos". Incidents screen: session, score, rules, action; detail.
- S3 (CON-02): "Tras desbloquear, la siguiente petición de esa sesión no recibe 403 por bloqueo". Active blocks screen with unblock button.
- S4 (CON-03): "Una IP permitida no se bloquea; una IP bloqueada a mano sí". Allowlist and manual block screen.
- S5 (CON-04): "Editar crea una versión nueva y el motor la usa". Policies screen: thresholds and weights, versioned.
- S6 (CON-05): "Con un registro alterado a mano, la verificación falla y lo indica". Audit screen with chain verification.
- S7 (PRD 4 security): the engine key lives only on the Next.js server; attacker data (paths, user agents) is always shown as escaped text; every action asks for confirmation and a reason.
- S8 (scope): five screens only; no charts, multi-tenant, complex roles; the console talks only to `/internal/*`, never to Redis or the `engine` schema; it is not required for the SDK or engine to work.

## Tasks

- [x] T1 [S8] skeleton: app, env validation, `console` schema + migrator, shell with the five routes, /api/health, Dockerfile, compose, CI — inline — done
- [x] T2 [S1] authentication (Risk item 2; own commit) — inline — done
- [x] T3 [S2,S3,S4,S5,S6,S7] engine client and read screens — inline — done
- [x] T4 [S1,S3,S4,S5,S6,S7] actions with confirmation, reason, CSRF (Risk item 2; own commit) — inline — done
- [ ] T5 [all] end-to-end smoke, browser check, docs, independent verification — inline — docs done; verifier pending; browser check not possible (Chrome extension not connected)

## Log

- L1 (2026-12-07): "ok vmos con el siguiente paso, seria terminar el prd4. no?"
- L2 (2026-12-07): "la 1, usuarios propios" (own operators in the console's own table; several operators).
- T1 decisions: Next 16.5 / React 19.3 / Tailwind 4.3, `output: standalone` with the trace rooted at the repository. Migrations run when the server starts (`instrumentation.ts`), so the standalone image needs no separate step, and a bad environment or database stops the boot. Server code that the command line also uses (`src/server/*`) imports with explicit `.ts` extensions and avoids non-erasable syntax, so Node 24 runs it directly (`node scripts/create-operator.ts`) without a build. The compose `console` service runs in production mode, so the dev console key is now 32+ characters (the engine's default changed to match). Health answers on the console's own database only: the engine being down must not make the console look dead.
- T1 verification: 10 unit + 4 integration tests, lint and build clean; the image boots healthy, created `console.*` tables, answers 307 `/` -> `/incidents`, security headers present.
- T2 decisions: scrypt (N=2^15) with parameters inside the stored hash and a cap when verifying; sessions are server-side, only the SHA-256 of the token is stored; idle 30 min / absolute 8 h; login lock = 5 failures per username or 20 per IP in 15 min, counted since the last success; a wrong username costs the same as a wrong password (dummy hash). Cookie `__Host-ztg_console` in production. `proxy.ts` only redirects when no cookie and sets the CSP nonce; `verifySession()` (database) guards every page and `authorizeAction()` also checks the per-session CSRF token. Operators come from `operator:create` (password from prompt/stdin, `--reset` ends their sessions).
- T2 verification: 23 unit + 21 integration tests, lint/tsc/build clean; against the real image: bad password 200+error, foreign Origin 500 (refused), good login 303 + cookie `HttpOnly; Secure; SameSite=Strict`, forged cookie redirected to /login, CSP nonce present.
- T3 decisions: `engine/client.ts` is `server-only`, sends the key as a Bearer token, times out (8 s; 60 s for the chain check), refuses redirects, and builds its own error messages: the engine's body or the network error is never shown, only a short plain-text explanation on 409/400. Paths are URL-encoded. Attacker data goes through one `Untrusted` component (escaped, cut, monospace, wraps anywhere). Time is always UTC. Filters live in the address (GET forms), pagination by `before` cursor.
- T3 verification: 46 unit tests + a source test (no raw HTML, the key only in `env.ts` and `engine/client.ts`, client components import no server code); real stack: all five screens 200 with data, a seeded incident with `<script>`/`<img onerror>`/`<svg onload>` in its session and rule detail shows as escaped text, key absent from pages and from `.next`, 404 for a missing incident.
- T4 decisions: every action goes through one `run()`: `authorizeAction` (session from the database + CSRF token) first, then `parseReason` (mandatory, 1-500), then the engine; the operator is `session.username` and a form field named `operator` is never read. Two-step confirmation is a `<details>` (works before scripts load): trigger, summary of the effect, reason, confirm button. A policy is published on top of the version the form was loaded from: the action re-reads the active one, refuses if it moved (and again if the engine says 409), keeps the allowlist (edited on its own screen), and refuses a publish that changes nothing. Engine errors are mapped to our own wording.
- T4 verification: 61 unit + 38 integration tests (actions: no session/forged cookie/expired -> redirect to /login and no engine call; missing, wrong or another operator's CSRF -> refused, no engine call; operator from the session; reason required; stale/invalid policy; engine refusal/401/500/dropped connection never leak the key or raw bodies). Real stack: forged CSRF refused, empty reason refused, real unblock lifted the block and the engine audit shows `operator:ana` with the reason.
