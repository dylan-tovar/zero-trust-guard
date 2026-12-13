# console

The operator's window onto the risk engine. Five screens: incidents, active blocks, allowlist and manual blocks, policies, and the audit chain. Operators sign in with their own username and password, review what the engine did and, with a reason, change it.

It is a Next.js app (App Router, Tailwind v4) that renders on the server. The browser never talks to the engine: every call to `/internal/*` leaves from the console's server with `CONSOLE_KEY`, which exists only in `src/server/env.ts` and `src/server/engine/client.ts`. It is not required for the SDK or the engine to work.

## Run it

```bash
ZTG_LAB_URL=http://localhost:3000/lab docker compose up -d --build --wait      # everything: engine, demo and console
docker compose exec console node scripts/create-operator.ts ana   # asks for a password (12+ characters)
```

Open <http://localhost:3001>. Locally: `pnpm --filter console dev`, with `DATABASE_URL`, `ENGINE_URL` and `CONSOLE_KEY` set (the key must match the engine's `CONSOLE_KEY`; in production it needs 32+ characters).

Operators are created only from the command line; there is no sign-up page. `--reset` changes a password and ends that operator's sessions. The password comes from the terminal without echo, or from stdin when piped, never from an argument.

| Variable | |
| --- | --- |
| `DATABASE_URL` | PostgreSQL. The console keeps its own `console` schema (operators, sessions, login attempts) and migrates it when it starts. It never reads the engine's `engine` schema. |
| `ENGINE_URL` | The risk engine, on the private network. |
| `CONSOLE_KEY` | Sent as `Authorization: Bearer` to `/internal/*`. |
| `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | A session ends after this much inactivity (30) or this long in total (8). |
| `LAB_URL` | The demo's attack lab. Set it only where the demo API runs; without it the console shows no link to the lab. With Compose: `ZTG_LAB_URL`. |
| `CONSOLE_INSECURE_COOKIE` | `true` drops `Secure` and the `__Host-` prefix from the session cookie. Only for plain HTTP on your own machine; the Compose stack sets it. |

## How it keeps its promises

| Requirement | How | Where it is tested |
| --- | --- | --- |
| CON-06: nothing without a session | `proxy.ts` redirects visitors with no cookie; every page and action asks the database again (`verifySession`). Sessions are server-side and revocable; only the SHA-256 of the token is stored. | `test/auth.int-spec.ts`, `test/actions.int-spec.ts` |
| CON-06: sign-in cannot be guessed | scrypt hashes, one answer for a wrong username or password (same cost), a lock after 5 failures per username or 20 per address in 15 minutes. | `test/auth.int-spec.ts` |
| CON-06: no forged actions | Cookie `__Host-` prefixed, `HttpOnly`, `Secure`, `SameSite=Strict`; Next checks the `Origin` of every action; and every form carries the session's CSRF token, which each action compares. | `test/actions.int-spec.ts` |
| CON-06: every action names who | The operator is the one in the session; a form field called `operator` is never read. The reason is mandatory and the engine writes both into the audit chain. | `test/actions.int-spec.ts` |
| Attacker data is inert | Paths, user agents and session ids are shown only as escaped text (`Untrusted`: cut, monospace); no raw HTML anywhere (a test greps the source); CSP with a nonce, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: same-origin` (nothing is sent to other sites; `no-referrer` would make some browsers post `Origin: null`, which Next.js refuses). | `src/components/ui.spec.tsx`, `test/no-raw-html.spec.ts` |
| The engine key stays on the server | `server-only` module; a test lists the only files that may name it; errors shown to operators are written by the console, never copied from the engine. | `test/no-raw-html.spec.ts`, `src/server/engine/client.spec.ts` |
| CON-01 to CON-05 | The five screens read `/internal/*`; writes go through a two-step confirmation (button, then summary and reason). A policy edit publishes on top of the version the form was loaded from and says so if another was published meanwhile. | `test/actions.int-spec.ts` |

## Not here

Charts, several roles, sign-up, password recovery and two-factor sign-in. Reaching the console from outside (VPN, tunnel) is a deployment matter: keep it, like the engine's `/internal/*`, off the open Internet. Behind a reverse proxy, the proxy must set `X-Forwarded-For`, which the login lock uses.

## Tests

```bash
pnpm --filter console test        # unit, then integration (needs the compose Postgres)
```
