# risk-engine

The analyst behind `@dylantovar/zero-trust-guard`. It works in the background, never on the request path: it ingests the SDK's events, scores each session from 0 to 100, blocks and revokes the critical ones, keeps an audit trail that cannot be rewritten silently, and sends a signed webhook when it blocks.

## Run it

```bash
pnpm up                                          # Redis and Postgres (from the repo root)
export DATABASE_URL=postgresql://ztg:ztg-dev-only@localhost:5432/ztg
export ENGINE_KEY=a-local-development-key
pnpm --filter risk-engine build
pnpm --filter risk-engine migrate                # creates the `engine` schema
pnpm --filter risk-engine start                  # http://localhost:4000
```

Or in containers, next to the demo: `docker compose --profile full up -d --build`.

## Settings

See `env.example`. The engine fails at boot, listing every problem, when a setting is invalid. `ENGINE_KEY` is the secret the SDK sends; in production it needs at least 32 characters. `REDIS_KEY_PREFIX` must equal the SDK's, because the engine writes the keys the SDK reads.

## Webhook

When the engine blocks a session or an address, it can send a signed alert to `WEBHOOK_URL`. The body is JSON: `type`, `incidentId`, `action` (`block_session` or `block_ip`), `sid`, `ip`, `score`, the `rules` that took points (with when and why), `policyVersion` and `at`.

Every request carries:

| Header | Meaning |
| --- | --- |
| `x-ztg-timestamp` | Unix seconds when this attempt was sent |
| `x-ztg-signature` | `sha256=` + HMAC-SHA256 of `<timestamp>.<body>` with `WEBHOOK_SECRET` |
| `x-ztg-delivery` | One id per alert, the same on every retry: use it to deduplicate |

A receiver must compare the signature in constant time and refuse an old timestamp (`verifySignature` in `src/webhook/signature.ts` does both). Delivery runs in the background. A network error, a timeout, `408`, `429` and `5xx` are retried up to `WEBHOOK_MAX_ATTEMPTS` times; any other answer is final. A delivery that never succeeds is logged and written to the audit log as `webhook_failed`; the block stays in force.

## Audit

Each audit record carries `hash = SHA-256(prev_hash + canonical content)`, so changing or deleting one breaks every record after it. Someone who controls the database could recompute the whole chain, so the latest hash is also copied to `AUDIT_ANCHOR_FILE` (append-only, every `AUDIT_ANCHOR_INTERVAL_SECONDS` while it changes). Put that file on its own volume, ideally write-once storage.

```bash
pnpm --filter risk-engine audit:verify   # needs DATABASE_URL and AUDIT_ANCHOR_FILE; exit code 1 when the chain fails
```

Records written after the last copy are covered by the chain but not yet by the anchor.

## Tests

```bash
pnpm --filter risk-engine test:unit     # no services needed
pnpm --filter risk-engine test:int      # needs Redis and Postgres (`pnpm up`); each file uses its own database and key prefix
```
