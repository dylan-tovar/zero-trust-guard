---
title: Try the demo
description: Attack a demo API and watch the console react, with one command.
sidebar:
  order: 2
---

You only need Docker.

```bash
npx @dylantovar/zero-trust-guard-cli demo
```

It starts everything from prebuilt images, creates the console user `ana` with a random password, prints it and opens the attack lab. The first run takes about a minute.

| Open | What you do there |
| --- | --- |
| `http://localhost:3000/lab` | Steal a token, replay a request, enumerate orders |
| `http://localhost:3001` | Sign in as `ana`, see the incident and why it happened, unblock it |

Use `localhost`, not `127.0.0.1`: DPoP proofs sign the URL.

Stop it with `npx @dylantovar/zero-trust-guard-cli demo down`. Add `--wipe` to erase the data too.
