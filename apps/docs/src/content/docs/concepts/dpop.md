---
title: DPoP
description: What a DPoP proof contains and every check the guard makes on it.
sidebar:
  order: 3
---

DPoP (Demonstrating Proof of Possession, [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449)) makes the client prove, on each request, that it holds the private key its token is bound to.

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Guard
    participant R as Redis
    C->>G: Authorization: DPoP token, DPoP: proof
    G->>G: Verify the access token
    G->>G: Verify the proof against the token
    G->>R: Was this proof used before?
    R-->>G: No, remember it
    G-->>C: Request reaches your controller
```

## Why DPoP and not mTLS

Both bind a token to a key, so a stolen token is useless on its own. They differ in **where** the client proves it holds the key: [mTLS](https://www.rfc-editor.org/rfc/rfc8705) does it once, when the connection opens, with a client certificate; DPoP does it on every request, with a signature in a header.

| | mTLS | DPoP |
| --- | --- | --- |
| Certificates | Must be issued, renewed and revoked | None: the client generates its own key |
| Browsers | Awkward: the user has to install or pick a certificate | Works with WebCrypto |
| Proxies and load balancers | Whatever terminates TLS must pass the certificate to your app | An ordinary header, passed through |
| Replay | Covered by the TLS connection | Must be [checked](/zero-trust-guard/concepts/replay/) |
| Cost per request | Nothing extra after the handshake | A signature check and a Redis lookup |
| Fits best | Server to server | Web and mobile apps |

Zero-Trust Guard is a library you add to an existing NestJS API. mTLS would ask you to run a certificate infrastructure and reconfigure your proxy; DPoP asks you to install a package. The price is replay protection, which the guard handles for you.

## What is inside a proof

A proof is a short signed JWT, made fresh for one request. Its header carries the public key.

| Field | Says | The guard rejects it when | Stops |
| --- | --- | --- | --- |
| `typ` | "I am a DPoP proof" | It is not `dpop+jwt` | Passing off another JWT as a proof |
| `jwk` | The public key | It is missing, or contains private key material | Malformed or leaking clients |
| `htm` | HTTP method | It differs from the request | Reusing a `GET` proof for a `POST` |
| `htu` | URL without query | It differs from your public origin plus the path | Reusing a proof on another endpoint or server |
| `iat` | When it was made | It is more than 60 seconds off | Using an old captured proof |
| `ath` | Hash of the access token | It does not match the token sent | Pairing a proof with a different token |
| `jti` | Unique id | It is missing, longer than 256 characters, or [already used](/zero-trust-guard/concepts/replay/) | Replay |

Last, the fingerprint of `jwk` must equal the token's `cnf.jkt`. If it does not, the answer is `dpop_mismatch`; every other proof failure is `invalid_dpop`. A reused `jti` is `replay`.

## Why `htu` ignores request headers

The guard builds the expected URL from the `publicOrigin` you configure, never from `Host` or `X-Forwarded-*`. A client controls those headers, so trusting them would let it choose what its proof is compared against. It also keeps the check correct behind a proxy.

:::tip
If every proof fails with `invalid_dpop` in production, check that `publicOrigin` is exactly the origin your clients sign.
:::
