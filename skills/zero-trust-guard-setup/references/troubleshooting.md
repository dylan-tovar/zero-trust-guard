# Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `[zero-trust] invalid configuration: ...` at boot | Invalid option | Apply the message; `full` needs `accessToken` and `publicOrigin` |
| `NOAUTH Authentication required` | A Redis client without the password (the guard's or another library's, such as BullMQ) | Check which connection lacks it |
| `Redis not ready yet` | Wrong URL or Redis down | Check host, port, password |
| `401 invalid_token` | Not `Authorization: DPoP`, HS256, no `cnf.jkt`, wrong issuer, audience or key, expired | See `full-mode.md` |
| `401 invalid_dpop` | `publicOrigin` or path prefix differs from the URL signed; client clock off by over 60 s | Compare them exactly |
| `401 dpop_mismatch` | Proof signed with another key than `cnf.jkt` | Keep the key used at login (`persistent`) |
| `401 replay` | The same proof sent twice, often by an HTTP retry | Sign again on every attempt |
| `429` for many users at once | Behind a proxy without trusting it, so all share one IP | Express `trust proxy`, or Fastify `trustProxy` set to the proxy's address |
| `429` the guard did not log | Another limiter, such as `ThrottlerGuard` | Decide which one limits |
| `403 low_score` or `blocked` | The engine penalized the session or address | Check the incident in the console, unblock there |
| `503 engine_down` | No engine heartbeat on a `@MinTrustScore` route | Start the engine; check it uses the same Redis and prefix |
| No `[ZeroTrust]` lines | `debug` logs hidden, or a non-HTTP transport | Enable debug in the Nest logger |
| No incidents | No `riskEngine`, wrong `ENGINE_KEY`, different Redis, or no `sessionId` | Check in that order |
| `readiness` prints `UNKNOWN` or "No readiness data" | Fewer than 100 requests in the window, a different `--prefix` than `redis.keyPrefix`, a different Redis, or an SDK older than 0.2.0 | Send traffic and rerun, or fix the flags. Never read `UNKNOWN` as safe |
| `readiness` or `events`: "Could not read Redis" | Wrong `--redis-url`, or Redis needs a password | The user passes the URL with the password |
| `events` finds nothing | `eventStream` is off by default, or the prefix differs | Enable `eventStream: {}`, restart, let it serve traffic |
| pnpm `ERR_PNPM_IGNORED_BUILDS` during install | A dependency's build script needs a decision; `package.json` may already be changed | The user decides it in `pnpm-workspace.yaml`, then run `init` again |

Log lines carry no session id or IP on purpose.
