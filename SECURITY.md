# Security policy

Zero-Trust Guard is an early-stage project (0.x) maintained by one person. It has **not** had an external security audit. Read [what the guard does and does not cover](README.md) before relying on it in production.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub: go to the [Security tab](https://github.com/dylan-tovar/zero-trust-guard/security/advisories/new) and choose **Report a vulnerability**.

Include, when you can:

- the affected package and version (`@dylantovar/zero-trust-guard`, the CLI, the risk engine or the console);
- the mode in use (`observe`, `rate-limit` or `full`);
- steps or a small proof of concept that reproduce it;
- what an attacker gains (for example: bypassing a block, replaying a request, reading data).

## What to expect

This is a best-effort, single-maintainer project, so these are goals, not guarantees:

- acknowledgement within 7 days;
- an assessment and a plan within 14 days;
- a fix released as a patch version, with credit to you in the advisory unless you prefer to stay anonymous.

## Supported versions

Only the latest `0.x` release receives security fixes.

## In scope

- Bypassing DPoP validation, anti-replay, rate limits, blocks or route scoring in the SDK.
- Spoofing or rotating a session so blocks and scoring no longer apply.
- Authentication or authorization flaws in the risk engine API or the console.
- Leaking secrets, tokens or personal data through events, logs or the audit chain.

## Out of scope

- Findings that need a modified or already compromised server, or a stolen private key.
- Attacks on traffic the guard does not see (WebSockets and other non-HTTP transports, GraphQL).
- Volumetric denial of service. Put a CDN or WAF in front of the API.
- The public demo credentials and development keys in `docker-compose.yml`. They are meant for local use only, and the demo ports listen on `127.0.0.1`.
- Vulnerabilities in third-party dependencies with no practical impact here; report those upstream.
