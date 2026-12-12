---
title: OWASP coverage
description: What the guard prevents, what it only detects and what it does not cover for A01 Broken Access Control and A07 Authentication Failures of the OWASP Top 10 2025.
sidebar:
  order: 8
---

The guard speaks to two categories of the [OWASP Top 10 2025](https://owasp.org/Top10/): **A01 Broken Access Control** and **A07 Authentication Failures**. It is not an audit tool and it covers neither category in full. This page says exactly where it helps and where it stops.

Three words are used on purpose:

- **Prevents**: the bad request never reaches your code.
- **Detects**: the guard needs to see some bad requests first, then lowers the score, blocks or records. A patient attacker may stay under the thresholds.
- **Not covered**: the guard does not see it. Your application has to.

## A01 Broken Access Control

The guard does **not** do authorization: each controller must still check who owns the resource. What it can do is notice someone looking for what they should not reach.

| What the attacker does | What the guard does | Rule |
| --- | --- | --- |
| Asks for many identifiers and gets refused (403 or 404) | **Detects.** The session loses trust and is blocked. A query string counts as a different resource | [`enumeration`](/zero-trust-guard/concepts/trust-score/) |
| Spreads that search over several sessions of one user | **Detects** | `accountEnumeration` |
| Asks for several protected things (admin, transfers) and the application refuses | **Detects.** Counts only 403s your application returns, on routes marked `@MinTrustScore` | `privilegeProbing` |
| Reads many different resources of one route template and gets answers | **Detects, but only observes by default**: it records the incident and takes no points until you set them | `resourceWalk` |

**Not covered in A01**

- **One request that returns someone else's data with a 200.** The guard does not know who owns each resource, so a single insecure direct object reference leaves no trace. `resourceWalk` only sees a walk of many.
- A walk slower than the thresholds, or one spread over **different users**: the rules count per session and per user, never across users.
- Consecutive identifiers: `resourceWalk` counts different resources, not whether they are in sequence. It has one threshold for every route.
- Missing authorization checks, privilege escalation by changing a role, CORS misconfiguration and forced browsing to unlinked pages that answer 200.
- Any transport that is not HTTP.

## A07 Authentication Failures

| What the attacker does | What the guard does | Needs |
| --- | --- | --- |
| Uses a **stolen access token** from another machine | **Prevents.** The token is bound to a key the thief does not have ([DPoP](/zero-trust-guard/concepts/dpop/)) | `full` mode |
| Sends a **captured request** again | **Prevents.** Each proof is accepted once ([replay](/zero-trust-guard/concepts/replay/)) | `full` mode |
| Uses a session from another IP or user agent | **Detects.** Takes a few points | `networkChange` |
| **Password spraying**: one address tries many different accounts | **Detects and blocks the address** for an hour | `@LoginRoute()` on the sign-in route |
| **Credential stuffing**: many addresses fail on one account | **Records** it in the audit log and **never blocks** the account, or an attacker could lock its owner out | `@LoginRoute()` on the sign-in route |

The sign-in rules count different accounts and addresses, and the SDK sends only a short hash of the account, never the account itself. They are on by default in a new database and **off** in a policy stored before they existed. See [trust score](/zero-trust-guard/concepts/trust-score/).

**Not covered in A07**

- Weak or breached passwords, password rules and multi-factor authentication. They belong to your identity provider or your sign-in code.
- A **slow or distributed** attack, with few attempts per address and per account, stays under the thresholds.
- Credential stuffing is **only reported**. Nothing stops the attempts: the address is not blocked by that rule.
- Session fixation, insecure password recovery and tokens that never expire.
- Bearer tokens in `observe` or `rate-limit` mode: without `full` mode there is no proof of possession.

## In the console

Incidents and blocks carry a tag with their category, so you can filter your review by what it means:

| Rule | Tag |
| --- | --- |
| `enumeration`, `accountEnumeration`, `resourceWalk`, `privilegeProbing` | A01 Broken Access Control |
| `replay`, `networkChange`, and a block for password spraying | A07 Authentication Failures |
| `repeatedFailures`, `rateAbuse` | No tag. A run of errors or a flood is not an access-control or authentication failure by itself |

An address blocked for password spraying has its tag on the Blocks page. The incident of that block is not tagged on the incidents list.

The tag says what a rule is **about**, not that your application is vulnerable. Read it together with the [threat model](/zero-trust-guard/concepts/threat-model/).
