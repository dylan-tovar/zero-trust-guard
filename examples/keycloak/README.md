# Full mode with Keycloak

You do not need to write your own login to use `full` mode. Keycloak can issue access tokens bound to the client's DPoP key (`cnf.jkt`) and with a session id (`sid`), which is exactly what the guard asks for. Keycloak supports DPoP officially from version 26.4 (it was a preview feature from 23).

This folder is a working example: Keycloak, Redis and a two-route NestJS API in `full` mode.

## Run it

You need Docker and Node 20+.

```bash
cd examples/keycloak
docker compose up -d        # Keycloak on :8080 (takes about a minute), Redis on :6379
npm install
npm run api                 # in one terminal: the guarded API on :3100
npm run demo                # in another: honest client, stolen token, replay
```

Expected output:

```
token type: DPoP
honest client, /products                 200
thief with a Bearer header only          401
thief with the stolen token, own key     401
same request, first time                 200
same request replayed                    401
```

Stop everything with `docker compose down -v`. The users, passwords and admin account here are public development values: never reuse them.

## What you configure in Keycloak

[`realm.json`](realm.json) is imported on start. By hand, in a realm and a client of your own:

1. **Client → Capability config → Require DPoP bound tokens**: on. Keycloak then binds the access token to the key in the client's DPoP proof.
2. **Client → Client scopes → dedicated scope → Audience mapper**: add your API's name (here `ztg-api`) with **Add to access token** on. Without it the token has no `aud` for your API and the guard answers `401`.
3. Nothing for `sid`: Keycloak puts the session id in the access token already.

## What you configure in the guard

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com',                  // the origin your clients call, not Keycloak's
  accessToken: {
    issuer: 'https://auth.example.com/realms/myrealm',      // the token's `iss`, exactly
    audience: 'my-api',                                     // the audience mapper's value
    key: createRemoteJWKSet(new URL('https://auth.example.com/realms/myrealm/protocol/openid-connect/certs')),
    algorithms: ['RS256'],                                  // Keycloak's default; see below
  },
});
```

Two details that are easy to miss:

- **`accessToken.algorithms`**: the guard allows only `ES256` by default, and Keycloak signs access tokens with `RS256` by default. Without `algorithms: ['RS256']` every token is rejected. This setting covers the access token only: the client's DPoP proofs stay `ES256` (`dpop.algorithms`).
- **`issuer`** must match the `iss` claim character by character, including the scheme and port Keycloak sees. Behind a proxy, set Keycloak's hostname so the issuer is the public one.

## What your client does

The client signs every request, the call to Keycloak's token endpoint included. `DpopClient` from the SDK does both:

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.create();                   // in a browser: DpopClient.persistent()
const res = await client.fetch(`${keycloak}/realms/myrealm/protocol/openid-connect/token`, {
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ /* your grant */ }),
});
client.setAccessToken((await res.json()).access_token);
await client.fetch('https://api.example.com/products');
```

This example uses the password grant because it fits in a script. For a real web app use the authorization code flow with PKCE: the proof goes on the token request the same way, and Keycloak can also require `dpop_jkt` on the authorization request to bind the whole flow.

## What this does not solve

- The token endpoint is Keycloak's job: the guard does not protect it. Put its own rate limits and brute-force detection in front of it (Keycloak has them in the realm settings).
- Refresh tokens: this example does not exercise them. Check the DPoP section of the Keycloak documentation for how your version binds them.
- Keycloak releases change; this example was checked against `quay.io/keycloak/keycloak:26.4`.
