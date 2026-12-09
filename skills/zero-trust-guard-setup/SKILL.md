---
name: zero-trust-guard-setup
description: "Trigger: install or debug zero-trust-guard, DPoP in NestJS, protect a NestJS API from token theft. Integrate @dylantovar/zero-trust-guard safely."
license: MIT
metadata:
  author: "dylan-tovar"
  version: "1.0"
---

## Activation Contract

Load when a NestJS project adds, configures, tightens or debugs `@dylantovar/zero-trust-guard` (0.1.1+).

## Hard Rules

- Start in `observe`. Move up one mode only with the user's explicit approval, backed by observed events.
- Never read, print or edit `.env` files with real values. Tell the user which variable names to set.
- Work on a separate branch. Show the `--dry-run` plan before writing anything.
- Never derive `sessionId` from unverified input (decoded JWT, header, cookie or body).
- Never claim protection you did not test. Report each check as observed or not verified.
- Do not set `onEngineDown: 'fail-open'` or `@Public()` just to silence an error.

## Decision Gates

| Finding | Action |
|---------|--------|
| Not NestJS 10-12 on Express, or Redis Cluster | Stop: unsupported |
| Redis already configured | Reuse it, with its password; add no second one |
| Tokens are HS256 | `observe`/`rate-limit` only; use `assets/session-id.ts`. `full` needs an asymmetric issuer |
| Reverse proxy or load balancer | Configure Express `trust proxy` before `rate-limit` |
| Webhooks from third parties | `@Public()`; check their volume against the IP limits |
| Wants `full` | Follow every gate in `references/full-mode.md` |
| Wants scores, blocks, console | Follow `references/engine.md` |
| Something fails | Use `references/troubleshooting.md` |

## Execution Steps

1. Inspect: Nest version and adapter, package manager, root module, how config loads, global guards, auth scheme and token algorithm, Redis settings, proxy, webhooks, WebSockets.
2. Run `npx @dylantovar/zero-trust-guard-cli init --dry-run` (in a monorepo add `--cwd <api>`). If the user must approve writes to `.env`, let them run `init` themselves.
3. Wire options with `forRootAsync` when the project uses `ConfigService`.
4. Add `sessionId`; without it no session is scored outside `full`.
5. Classify routes: `@Public()` for login, health and webhooks; `@MinTrustScore(n)` for money, data export and account changes.
6. Verify: app boots, Redis connects, a request logs a `[ZeroTrust]` line (allowed ones are `debug`; problems are `warn` with `would_reject=`).
7. Compare behavior with the previous branch: same status codes for the same requests.

## Output Contract

Report: files changed, current mode, evidence per check, routes classified, what the guard does NOT cover here (WebSockets and non-HTTP, authorization, DDoS, XSS signing with the user's key), and the next mode's blockers.

## References

- `references/full-mode.md`
- `references/engine.md`
- `references/troubleshooting.md`
- `assets/session-id.ts`
