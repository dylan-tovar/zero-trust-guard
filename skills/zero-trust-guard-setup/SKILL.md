---
name: zero-trust-guard-setup
description: "Trigger: install or debug zero-trust-guard, DPoP in NestJS, protect a NestJS API from token theft. Integrate @dylantovar/zero-trust-guard safely."
license: MIT
metadata:
  author: "dylan-tovar"
  version: "1.3"
---

## Activation Contract

Load when a NestJS project adds, configures, tightens or debugs `@dylantovar/zero-trust-guard` (0.2.0+; older versions lack `readiness` and `events`).

## Hard Rules

- Start in `observe`. Move up one mode only with the user's explicit approval, backed by `readiness` output or observed events, never by a guess.
- Never read, print or edit `.env` files with real values. Tell the user which variable names to set.
- Work on a separate branch. Show the `--dry-run` plan before writing anything.
- Never derive `sessionId` from unverified input (decoded JWT, header, cookie or body).
- Never claim protection you did not test. Report each check as observed or not verified.
- Do not set `onEngineDown: 'fail-open'` or `@Public()` just to silence an error.
- Do not turn `readiness` off, and do not turn `eventStream` on, without telling the user: the first writes counters to their Redis by default, the second stores events there (without ip, sid or user agent unless `includeIdentifiers`).

## Decision Gates

| Finding | Action |
|---------|--------|
| Not NestJS 10-12 on Express or Fastify, or Redis Cluster | Stop: unsupported |
| Fastify | Needs SDK 0.3.0 or later: older versions drop `Retry-After` and report no final status, so enumeration goes undetected |
| Redis already configured | Reuse it, with its password; add no second one |
| Tokens are HS256 | `observe`/`rate-limit` only; use `assets/session-id.ts`. `full` needs an asymmetric issuer |
| Reverse proxy or load balancer | Configure Express `trust proxy`, or Fastify `trustProxy` with the proxy's address, before `rate-limit` |
| Webhooks from third parties | `@Public()`; check their volume against the IP limits |
| Wants to see it work before integrating | Suggest `npx @dylantovar/zero-trust-guard-cli demo`: about a minute, needs Docker and free ports 3000, 3001 and 4000. It is separate from the user's project; stop it with `demo down` |
| Asks whether it is safe to move up | Run `readiness` (step 8); `UNKNOWN` means not enough traffic, say so |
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
8. Before proposing the next mode, run `npx @dylantovar/zero-trust-guard-cli readiness --hours 24` (add `--prefix <keyPrefix>` if the app sets `redis.keyPrefix`, and `--redis-url` if it is not `$REDIS_URL` or localhost). It needs at least 100 requests: with fewer, report `UNKNOWN` and keep the mode. If the Redis URL carries a password, the user runs it. To see which requests a stricter mode would refuse, the user can enable `eventStream: {}` and run `... events --would-reject --since 6h`.

## Output Contract

Report: files changed, current mode, evidence per check, routes classified, what the guard does NOT cover here (WebSockets and non-HTTP, authorization, DDoS, XSS signing with the user's key), and the next mode's blockers as `readiness` reports them (route, share of traffic, reason).

## References

- `references/full-mode.md`
- `references/engine.md`
- `references/troubleshooting.md`
- `assets/session-id.ts`
