---
title: Keycloak
description: Usa Keycloak 26.4 o posterior para emitir los tokens atados.
sidebar:
  order: 3
---

Keycloak puede emitir él mismo tokens atados con DPoP, así que no escribes código de login. DPoP tiene soporte oficial desde la versión 26.4. Hay un ejemplo ejecutable en [`examples/keycloak`](https://github.com/dylan-tovar/zero-trust-guard/tree/main/examples/keycloak).

## En Keycloak

1. **Client → Capability config → Require DPoP bound tokens**: activado.
2. **Client → Client scopes → dedicated scope → Audience mapper**: agrega el nombre de tu API, con **Add to access token** activado. Sin esto todos los requests responden 401.
3. Nada para `sid`: Keycloak ya lo incluye.

## En el guard

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com', // tu API, no Keycloak
  accessToken: {
    issuer: 'https://auth.example.com/realms/myrealm', // el `iss` del token, exacto
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/realms/myrealm/protocol/openid-connect/certs')),
    algorithms: ['RS256'],
  },
});
```

`algorithms: ['RS256']` es el detalle que se suele olvidar: el guard solo permite `ES256` por defecto y Keycloak firma con `RS256`.

El endpoint de tokens es de Keycloak y el guard no lo protege. Activa la detección de fuerza bruta de Keycloak.
