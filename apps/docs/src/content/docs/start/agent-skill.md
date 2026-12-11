---
title: Use an AI coding agent
description: A skill that teaches your agent to add the guard without breaking your API.
sidebar:
  order: 4
---

The repository ships a skill, [`zero-trust-guard-setup`](https://github.com/dylan-tovar/zero-trust-guard/tree/main/skills/zero-trust-guard-setup), that teaches a coding agent to install, tighten and debug the guard.

## Add it to your project

For Claude Code:

```bash
git clone https://github.com/dylan-tovar/zero-trust-guard
mkdir -p <your-project>/.claude/skills
cp -r zero-trust-guard/skills/zero-trust-guard-setup <your-project>/.claude/skills/
```

Then, in your project, ask:

> Add zero-trust-guard to this API

## What the agent does

1. Inspects your project: NestJS version, how config loads, authentication, Redis, proxies and webhooks.
2. Shows the installer's plan before writing anything.
3. Installs the guard in `observe`, where nothing is rejected.
4. Suggests which routes are public and which need a higher [trust score](/zero-trust-guard/concepts/trust-score/).
5. Checks that the app behaves as before, and reports what it could not verify.

## What it will not do

- Move to a stricter mode without your approval and evidence from real traffic.
- Read or edit `.env` files with real values.
- Take a session id from a token it has not verified.
- Claim protection it did not test.

These are instructions the agent follows, not a technical barrier. Review its changes as you would anyone's.

Next: [mark your routes](/zero-trust-guard/start/mark-your-routes/).
