---
title: Do and don't
description: Practices that keep the guard effective, and mistakes that quietly disable it.
sidebar:
  order: 1
---

Most of these fail **silently**: the API keeps working and the protection is gone.

## Identity

| Do | Don't | What goes wrong |
| --- | --- | --- |
| Take the session id from the verified token | Read it from a header, cookie or body | An attacker rotates it and escapes every block |
| Check ownership in each controller | Assume a valid token means permission | Anyone logged in reads anyone's data |
| Keep access tokens short-lived | Issue tokens that last for days | A stolen key and token stay useful |

## Network

| Do | Don't | What goes wrong |
| --- | --- | --- |
| Trust only your own proxy | Trust every `X-Forwarded-For` | Clients pick their IP and dodge limits |
| Set `publicOrigin` explicitly | Expect it to be guessed from `Host` | Every proof fails behind a proxy |
| Keep the engine and console private | Publish their ports | Someone can try to lift blocks |

## Rollout

| Do | Don't | What goes wrong |
| --- | --- | --- |
| Start in `observe` and read `readiness` | Deploy `full` directly | You refuse your own users |
| Update every client before `full` | Forget scripts and server-to-server calls | They all get 401 |
| Choose `onEngineDown` on purpose | Keep the default without running the engine | Sensitive routes answer 503 |

## Clients

| Do | Don't | What goes wrong |
| --- | --- | --- |
| Sign a new proof on every attempt | Let an HTTP library retry the same request | `replay`, and the session loses trust |
| Keep the private key non-extractable | Export it to `localStorage` | Any script can steal it |

## Secrets

| Do | Don't |
| --- | --- |
| Back up the secrets file outside git | Commit it |
| Use different `ENGINE_KEY` and `CONSOLE_KEY` | Reuse one key for both |
