# Release 0.1.1

Fix what the first external integration found, and let a browser keep the DPoP key. Branch `fix/v0.1.1`, runner: vitest. No publish, tag or push without the user asking.

## Specs

- S1: "la private key que generamos la guardemos en un lugar seguro ... como una cryptokey en indexeddb": the client runs in a browser (no `node:crypto`) and can persist a non-extractable key pair in IndexedDB, and forget it.
- S2: the CLI uses the project's existing Redis settings (a password-protected Redis behind `REDIS_HOST`/`REDIS_PASSWORD`) instead of `redis://localhost:6379`.
- S3: the CLI does not generate a second Redis when the project already has one.
- S4: a failed install never reports "No files were changed" when the package manager changed files.
- S5: the user learns that without `sessionId` no session is scored outside `full`. Assumption: explain it, do not generate an unverified token decoder (a client could pick another user's session id).
- S6: the README engine guide works next to a project that already uses ports 5432/6379 and its own Redis.

## Tasks

- T1 (S1, inline)
- T2 (S2-S5, inline)
- T3 (S6, version 0.1.1, docs, inline)

## Log

- L1: "ok vamos a arreglar los bugs y otra cosa que quiero es que la private key que generamos la guardemos en un lugar seguro tal vez como cookie segura o algo asi. o como una cryptokey en indexeddb, se puede?"
- L2 (evidence): T1 e618a9d, SDK 180/180. T2-T3: CLI 106/106 (4 new tests red first), lint, build, pack of 0.1.1 and `docker compose config` clean. Not verified: the client bundled in a real browser; the engine against an external app with the new compose variables; the generated REDIS_HOST module compiled in a real project.
