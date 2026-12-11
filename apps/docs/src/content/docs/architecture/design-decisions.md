---
title: Design decisions
description: The main choices behind the project and the reason for each.
sidebar:
  order: 4
---

The full dated log is in [DECISIONS.md](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DECISIONS.md). These are the ones that shape how the system behaves.

| Decision | Reason |
| --- | --- |
| Tokens are bound with DPoP, not mTLS | No certificates to manage and no proxy changes. [Comparison](/zero-trust-guard/concepts/dpop/#why-dpop-and-not-mtls) |
| The score uses fixed rules, not machine learning | No production traffic to train on, and a block has to be explainable. [Details](/zero-trust-guard/concepts/trust-score/#why-rules-and-not-machine-learning) |
| Enumeration is also counted per user, but punished per session | Splitting a search over sessions no longer hides it, and the real owner of the account is not locked out. [Details](/zero-trust-guard/concepts/trust-score/#enumeration-across-sessions) |
| Rate limits use fixed windows, not sliding ones | One counter keeps the per-request script small; the limit stops abuse, it does not bill usage. [Details](/zero-trust-guard/concepts/rate-limits-and-blocks/#why-a-fixed-window) |
| `@Public()` skips credentials, not protection | A login endpoint needs no token, but still needs rate limits and blocks |
| A bound token sent as `Bearer` is rejected | Accepting it would let anyone downgrade away from the binding |
| Redis acts first, PostgreSQL follows | A block takes effect without waiting for the database; a failed write is retried |
| The event queue is in memory, not durable | Telemetry is best effort and must never fail a request; both sides count what they lose |
| The console has its own key, never the SDK's | The protected app is the likelier thing to leak; it must not be able to unblock anyone |
| Without a console key the internal API refuses everyone | A forgotten setting leaves it closed, not open |
| Unblocking a revoked session releases it | The revocation stays on record, and false positives can still be fixed |
| A rule added by an upgrade loads switched off | Upgrading must not start scoring with something no operator chose |
| Console sessions are stored on the server | Ending one takes effect on the next request |
| Passwords use `scrypt`, not `bcrypt` | It is memory-hard, built into Node and needs no native build |
