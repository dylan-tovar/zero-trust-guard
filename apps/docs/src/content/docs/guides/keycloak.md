---
title: Keycloak
description: Use Keycloak 26.4 or later to issue the bound tokens.
sidebar:
  order: 3
---

Keycloak can issue DPoP-bound tokens itself, so you write no login code. DPoP is officially supported from version 26.4. A runnable example is in [`examples/keycloak`](https://github.com/dylan-tovar/zero-trust-guard/tree/main/examples/keycloak).

## In Keycloak

1. **Client → Capability config → Require DPoP bound tokens**: on.
2. **Client → Client scopes → dedicated scope → Audience mapper**: add your API's name, with **Add to access token** on. Without it every request answers 401.
3. Nothing for `sid`: Keycloak already includes it.

## In the guard

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com', // your API, not Keycloak
  accessToken: {
    issuer: 'https://auth.example.com/realms/myrealm', // the token's `iss`, exactly
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/realms/myrealm/protocol/openid-connect/certs')),
    algorithms: ['RS256'],
  },
});
```

`algorithms: ['RS256']` is the detail people miss: the guard allows only `ES256` by default and Keycloak signs with `RS256`.

The token endpoint belongs to Keycloak and the guard does not protect it. Turn on Keycloak's brute-force detection.
