# Risk engine and console

The engine scores sessions from the SDK's events and writes blocks and scores to Redis. `npx @dylantovar/zero-trust-guard-cli demo` is a self-contained try-out with public development keys, up in about a minute (suggest it before integrating, not as the user's engine). It needs ports 3000, 3001 and 4000 free: stop another stack that uses them first.

## Run it next to the user's app

```bash
npx @dylantovar/zero-trust-guard-cli deploy        # add --redis-url '<url>' if the app has its own Redis
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust up -d --wait
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust exec console node scripts/create-operator.ts <username>
```

`deploy` writes the Compose file and `.env.zero-trust` with random secrets. Never read or print that file: tell the user which values to copy into the app (`ENGINE_KEY`, and `REDIS_PASSWORD` inside `REDIS_URL`). The user runs the operator command: it creates a password. For a Redis on the same machine the URL uses `host.docker.internal`.

## App side

```ts
riskEngine: { url: process.env.ENGINE_URL!, apiKey: process.env.ENGINE_KEY! },
sessionId: ..., // see assets/session-id.ts
```

- App and engine must use the same Redis and the same key prefix (`redis.keyPrefix` = `REDIS_KEY_PREFIX`).
- Session ids must match `[A-Za-z0-9_.-]{1,128}`, otherwise events are sent without a session.

## Confirm it works

In a test environment, with a test account, request 10 different resources that answer 404 within a minute (the default rule fires at 8). Expect an incident in the console, and in `rate-limit` or `full` mode a `403` once the session is blocked. In `observe` nothing is rejected.

## In production

Ports listen on `127.0.0.1` only. Reaching the console from elsewhere needs an SSH tunnel or an HTTPS proxy. HTTPS, backups and upgrades: `https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DEPLOY.md`. It is a single instance with an in-memory event queue.
