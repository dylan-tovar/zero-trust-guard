# demo-api

The NestJS API that `@dylantovar/zero-trust-guard` protects, and the target of `purple-bench`. It uses the SDK through the workspace package, exactly as a third party would: no SDK source is imported.

Everything in it is synthetic. It has no real business logic on purpose.

## Run it

```bash
pnpm run up                                      # Redis and Postgres (from the repo root)
export DATABASE_URL=postgresql://ztg:ztg-dev-only@localhost:5432/ztg
pnpm --filter demo-api build
pnpm --filter demo-api migrate                   # creates the `demo` schema
pnpm --filter demo-api seed                      # fixed data, safe to repeat
pnpm --filter demo-api start                     # http://localhost:3000
```

Or everything in containers: `docker compose up -d --build --wait` (seeds an empty database). To reset the data: `docker compose exec demo-api node dist/seed/seed.js`.

## Attack lab

With the Compose stack running, open <http://localhost:3000/lab>: run the whole attack with one button, or go step by step. A gauge shows the session's trust score live and which actions it still allows, and each answer is explained in English or Spanish (the same `ztg_lang` cookie as the console). If three different users from your address are blocked within an hour, and they are at least half of the users seen there, the address is blocked too, including this page: unblock it under Active blocks in the console. **Guess passwords** is the one step that needs no session: it tries fifteen accounts from your address, and the engine's sign-in rule (on by default in a new database, off in a policy stored before it existed: set `loginSprayAccounts` above 0 on the Rules page, under thresholds) blocks the address, so lift the block afterwards. Open the console beside it to see the incidents. It is not served when `NODE_ENV=production`. Open it through the `PUBLIC_ORIGIN` host (`localhost`, not `127.0.0.1`), because proofs sign the URL.

## Endpoints

| Endpoint | Criticality | Rules |
| --- | --- | --- |
| `POST /auth/login` | Public | Needs a DPoP proof. Issues an access token bound to the proof's key and a refresh token. |
| `POST /auth/refresh` | Public | Rotates the refresh token, bound to the same key. Reusing an old one revokes the session. |
| `GET /health` | Public | No credentials, no score. |
| `GET /products` | Low | `@MinTrustScore(30)` |
| `GET /orders/:id` | Medium | `@MinTrustScore(50)`, only the owner. Another user's order answers `404`, same as a missing one. |
| `POST /transfers` | Sensitive | `@MinTrustScore(70)`, only from your own accounts. |

Errors always look like `{ "error": "...", "reason": "..." }`, the same shape the SDK uses.

## Try it

Seeded users are `user01@demo.test` ... `user30@demo.test` (`purple-bench` asks for more with `SEED_LEGIT_USERS`) plus `attacker@demo.test`, all with the synthetic password `demo-password-1`. The attacker is a valid user on purpose: it is who enumerates other people's orders.

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.create();           // the private key never leaves the client
const res = await client.fetch('http://localhost:3000/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'user01@demo.test', password: 'demo-password-1' }),
});
const tokens = await res.json();                    // { access_token, token_type: 'DPoP', expires_in, refresh_token }
client.setAccessToken(tokens.access_token);
await client.fetch('http://localhost:3000/products');
```

A token stolen from this client is useless: sent as `Bearer`, or with a proof from another key, the SDK answers `401`.

**Refreshing.** A refresh request is signed like a login, with no access token. With `DpopClient`, call `client.setAccessToken(undefined)` first, otherwise the proof carries an `ath` claim and is refused as `invalid_dpop`.

## Configuration

The app refuses to start when the environment is invalid. `DATABASE_URL` is the only required variable.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | | Postgres connection string. |
| `REDIS_URL` | `redis://localhost:6379` | Used by the SDK. |
| `REDIS_KEY_PREFIX` | empty | Prepended to every SDK key, so one Redis can serve several apps. |
| `PORT` | `3000` | |
| `PUBLIC_ORIGIN` | `http://localhost:3000` | Origin clients sign into `htu`. Behind a proxy, the public one. |
| `ZERO_TRUST_MODE` | `full` | `observe`, `rate-limit` or `full`. |
| `ENGINE_URL` / `ENGINE_KEY` | empty | The risk engine's address and key. Set, the SDK sends its events there (`apps/risk-engine`). Empty: the SDK only logs. |
| `ZERO_TRUST_ON_ENGINE_DOWN` | `fail-open` | Use `fail-closed-sensitive` with the engine running. See below. |
| `RATE_LIMIT_PER_MINUTE` | `100` | Per session, before the SDK answers `429`. |
| `ZERO_TRUST_DISABLED` | `false` | Boots without the guard, only for `purple-bench`'s latency baseline. Read from the process environment; refused in production. |
| `ACCESS_TOKEN_ISSUER` / `ACCESS_TOKEN_AUDIENCE` | `zero-trust-guard-demo` / `demo-api` | Claims the SDK checks. |
| `ACCESS_TOKEN_TTL_SECONDS` | `300` | Access tokens are short. |
| `REFRESH_TOKEN_TTL_SECONDS` | `604800` | 7 days. |
| `ACCESS_TOKEN_PRIVATE_JWK` | throwaway key | ES256 private JWK. Required in production. `pnpm keys:generate` prints one. |
| `LOG_LEVEL`, `NODE_ENV`, `MIGRATIONS_DIR` | `info`, `development`, `./migrations` | |

## Things worth knowing

- **Ownership does not depend on the SDK.** The demo verifies the access token itself (signature, issuer, audience, expiry), so the owner checks hold even in `observe`. The SDK adds proof of key possession, replay protection, limits and scores on top.
- **`ZERO_TRUST_ON_ENGINE_DOWN` depends on the engine.** Without the risk engine there is no heartbeat, and `fail-closed-sensitive` would answer `503` on every route that has a minimum score, so a demo started on its own keeps `fail-open`. With the engine (`docker compose up`) it runs `fail-closed-sensitive`: if the engine's heartbeat stops, sensitive routes answer `503 engine_down`.
- **Revoking a session does not cancel access tokens already issued.** They expire within 5 minutes. The engine blocks the session in Redis, so the SDK refuses its next request, but a token's own lifetime still runs out on its own.
- **Two simultaneous refreshes with the same token count as reuse** and revoke the session. There is no grace window.
- **Password hashing is `scrypt`** from `node:crypto`, not `bcrypt`, which needs a native build step.
- **The seed truncates every demo table** and refuses to run when `NODE_ENV=production`. Seeded password salts are derived from the email so two runs match; real accounts must never do that.

## Tests

```bash
pnpm --filter demo-api test    # unit + e2e; needs Redis and Postgres from `pnpm run up`
```

Each e2e file creates a throwaway database and its own Redis key prefix, so files never interfere. The demo's own tests (ownership, rotation, transfers, seed) are separate from the SDK's.
