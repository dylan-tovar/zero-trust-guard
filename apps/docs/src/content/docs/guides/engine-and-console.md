---
title: Run the risk engine and console
description: Add behaviour scoring, automatic blocks, audit and the operator console.
sidebar:
  order: 4
---

The guard works alone. The engine adds [scoring](/zero-trust-guard/concepts/trust-score/), automatic blocks, the [audit chain](/zero-trust-guard/concepts/audit-chain/) and the console.

## Install

```bash
npx @dylantovar/zero-trust-guard-cli@latest deploy
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust up -d --wait
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust exec console node scripts/create-operator.ts ana
```

The console is at `http://localhost:3001`.

## Connect your app

Take the two secrets from `.env.zero-trust`. Your app and the engine must use the **same Redis**.

```bash
ENGINE_URL=http://localhost:4000
ENGINE_KEY=<ENGINE_KEY>
REDIS_URL=redis://:<REDIS_PASSWORD>@localhost:6379
```

```ts
riskEngine: { url: process.env.ENGINE_URL!, apiKey: process.env.ENGINE_KEY! },
```

The engine scores **sessions**. In `full` mode the session id comes from the token. In other modes set `sessionId: (req) => ...`, or nothing gets scored.

## Good and bad practice

| Do | Don't |
| --- | --- |
| Back up `.env.zero-trust` somewhere safe | Commit it |
| Reach the console through an SSH tunnel or an HTTPS proxy with restricted access | Publish the console openly: it can lift blocks |
| Keep the engine's port private | Expose it to the Internet |

Backups, restore and upgrades: [deployment guide](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DEPLOY.md).
