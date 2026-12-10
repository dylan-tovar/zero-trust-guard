# Deploy the risk engine and console

One command writes a production setup into your project. You need Docker with Compose on the server, and Node 20+ to run the command.

## Install

```bash
npx @dylantovar/zero-trust-guard-cli@latest deploy
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust up -d --wait
docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust exec console node scripts/create-operator.ts ana
```

The console is at <http://localhost:3001>. The commands below shorten the long prefix:

```bash
alias ztg='docker compose -f docker-compose.zero-trust.prod.yml --env-file .env.zero-trust'
```

| File | What it is | In git? |
| --- | --- | --- |
| `docker-compose.zero-trust.prod.yml` | The services, pinned to one version. `deploy` rewrites it, so put your changes in an override file. | Yes |
| `.env.zero-trust` | Random keys and passwords, readable only by you. `deploy` never changes one that exists. | **No**. Back it up somewhere safe. |

**Do not lose `.env.zero-trust`.** The database keeps the password it was created with, so `deploy` stops if it finds an installation without that file. On a fresh checkout of your project, copy the file back before running it.

## Connect your app

Copy these from `.env.zero-trust` into your app's environment. Your app and the engine must use the **same Redis**.

```bash
ENGINE_URL=http://localhost:4000
ENGINE_KEY=<ENGINE_KEY>
REDIS_URL=redis://:<REDIS_PASSWORD>@localhost:6379
```

**Your app already has a Redis?** Give it to the engine instead of running a second one:

```bash
npx @dylantovar/zero-trust-guard-cli@latest deploy --redis-url 'redis://:<password>@redis.internal:6379'
```

Switching an installation that is already running? Start it with `ztg up -d --wait --remove-orphans` so the bundled Redis stops. To go back to the bundled one, delete `ZTG_REDIS_URL` from `.env.zero-trust` and run `deploy` again.

For a Redis on the same machine use `host.docker.internal`, not `localhost`. On Linux that Redis must also listen on the Docker bridge, not only on `127.0.0.1`.

**Your app runs in Docker too?** Add it to the network `zero-trust-guard-prod_default` and use `http://risk-engine:4000` and `redis:6379`.

## Settings

Add any of these to `.env.zero-trust`, then run `ztg up -d --wait`.

| Variable | |
| --- | --- |
| `ZTG_CONSOLE_PORT`, `ZTG_ENGINE_PORT`, `ZTG_REDIS_PORT` | Move a port (defaults 3001, 4000, 6379). |
| `REDIS_KEY_PREFIX` | The same as your app's `redis.keyPrefix`. |
| `WEBHOOK_URL`, `WEBHOOK_SECRET` | Signed alerts when something is blocked ([format](../apps/risk-engine/README.md)). |

## Reach the console from another machine

Every port listens on `127.0.0.1` only. Keep it that way and pick one:

- **SSH tunnel** (nothing to set up): `ssh -L 3001:127.0.0.1:3001 you@your-server`, then open <http://localhost:3001> in Chrome or Firefox. Safari does not keep the session cookie without HTTPS.
- **HTTPS reverse proxy.** With [Caddy](https://caddyserver.com) on the server, this is the whole configuration:

  ```
  ztg.example.com {
    reverse_proxy 127.0.0.1:3001
  }
  ```

  Restrict who can reach it (VPN or an address allowlist): the console can lift blocks. Never publish the engine's port to the Internet.

## Back up

Backups go outside your project, so they never end up in git. Copy the audit file **before** the database: a database newer than its audit copy is fine, the opposite is not.

```bash
backup=~/ztg-backups/$(date +%Y%m%d-%H%M%S) && mkdir -p -m 700 "$backup"
ztg exec -T risk-engine cat /app/data/audit-anchor.ndjson > "$backup/audit-anchor.ndjson"   # the audit chain's copy outside the database
ztg exec -T postgres pg_dump -U ztg -Fc ztg > "$backup/ztg.dump"                            # incidents, rules, audit log, operators
cp .env.zero-trust "$backup/"
```

## Restore

Restore **both** files from the same backup: restoring only the database makes the audit verification fail.

```bash
backup=~/ztg-backups/<date>
ztg stop console risk-engine
ztg exec -T postgres pg_restore -U ztg -d ztg --clean --if-exists < "$backup/ztg.dump"
ztg run --rm --no-deps -T --entrypoint sh risk-engine -c 'cat > /app/data/audit-anchor.ndjson' < "$backup/audit-anchor.ndjson"
ztg up -d --wait
```

Redis is not part of the backup: blocks and scores in force stay as they are until they expire or you lift them.

## Upgrade

Back up first, then:

```bash
npx @dylantovar/zero-trust-guard-cli@latest deploy    # rewrites the compose file and shows what changes
ztg up -d --wait                                      # database migrations run on start
```

Migrations only go forward. To go back, run `deploy` with the older CLI (`@<version>`) and restore the backup taken before the upgrade.

## Limits

One instance of each service, one Redis (not Redis Cluster), and the engine keeps incoming events in memory: events in flight are lost if it restarts.
