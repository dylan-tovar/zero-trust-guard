# Risk engine and console

The engine scores sessions from the SDK's events and writes blocks and scores to Redis. Images are published only for `npx @dylantovar/zero-trust-guard-cli demo`, a self-contained try-out with public development keys, up in about a minute (suggest it before integrating, not as the user's engine). It needs ports 3000, 3001 and 4000 free: stop another stack that uses them first. To run the engine next to the user's own app, build it from a clone of `https://github.com/dylan-tovar/zero-trust-guard`.

## Run it next to an app with its own Redis

```bash
ZTG_REDIS_PORT=6380 ZTG_POSTGRES_PORT=5433 ZTG_CONSOLE_PORT=3002 \
ZTG_ENGINE_REDIS_URL=redis://:<password>@host.docker.internal:6379 \
ENGINE_KEY=<same key as the app> \
docker compose up -d --build --wait redis postgres risk-engine console
docker compose exec console node scripts/create-operator.ts <username>
```

The user runs these: they carry secrets and create a password. The demo API port is 3000 and the engine's 4000.

## App side

```ts
riskEngine: { url: process.env.ENGINE_URL!, apiKey: process.env.ENGINE_KEY! },
sessionId: ..., // see assets/session-id.ts
```

- App and engine must use the same Redis and the same key prefix (`redis.keyPrefix` = `REDIS_KEY_PREFIX`).
- Session ids must match `[A-Za-z0-9_.-]{1,128}`, otherwise events are sent without a session.

## Confirm it works

In a test environment, with a test account, request 10 different resources that answer 404 within a minute (the default rule fires at 8). Expect an incident in the console, and in `rate-limit` or `full` mode a `403` once the session is blocked. In `observe` nothing is rejected.

## Not for production as is

This Compose stack uses development defaults. A deployment needs `NODE_ENV=production`, keys of 32+ characters, a separate `CONSOLE_KEY`, a real database password, no `CONSOLE_INSECURE_COOKIE`, and engine and console off the Internet. It is a single instance with an in-memory event queue.
