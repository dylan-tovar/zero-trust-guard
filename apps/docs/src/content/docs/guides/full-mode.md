---
title: Enforce full mode
description: What the server, your login and your clients each need.
sidebar:
  order: 2
---

`full` rejects every non-public request without a DPoP-bound token and a fresh proof.

## Check these first

| Gate | Requirement |
| --- | --- |
| Token signing | Asymmetric (`ES256` by default). HS256 is not accepted |
| Token claims | `cnf.jkt`, `sid`, `iss`, `aud` and a short `exp` |
| Existing auth | Accepts `Authorization: DPoP <token>`. In Passport use `ExtractJwt.fromAuthHeaderWithScheme('DPoP')` |
| Every client | Web, mobile, servers and scripts all sign proofs |
| CORS | Allows the `Authorization` and `DPoP` headers |
| Risk engine | Running, or `onEngineDown: 'fail-open'` chosen [knowingly](/zero-trust-guard/architecture/when-things-fail/) |

## 1. The API verifies tokens

```ts
import { createRemoteJWKSet } from 'jose';

ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com', // the origin your clients call
  accessToken: {
    issuer: 'https://auth.example.com',
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/jwks')),
  },
  onEngineDown: 'fail-open', // until you run the risk engine
});
```

## 2. Your login issues bound tokens

If your identity provider cannot, the SDK includes an issuer:

```ts
// from '@dylantovar/zero-trust-guard/tokens'
TokenIssuerModule.forRoot({ issuer, audience, key: privateKey });
```

```ts
@Public() @Post('auth/login')
async login(@Headers('dpop') proof: string) {
  // check the credentials first
  const t = await this.issuer.issueForProof(proof, { method: 'POST', htu: `${origin}/auth/login`, sub: user.id });
  return { access_token: t.accessToken, token_type: t.tokenType, expires_in: t.expiresIn };
}
```

Already use Keycloak? See [Keycloak](/zero-trust-guard/guides/keycloak/).

## 3. Your clients sign every request

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.persistent({ name: 'my-app' }); // browser; in Node use DpopClient.create()
const res = await client.fetch(`${origin}/auth/login`, { method: 'POST', headers, body });
client.setAccessToken((await res.json()).access_token);
await client.fetch(`${origin}/products`);

await DpopClient.forget({ name: 'my-app' }); // on logout
```

- Sign again on every retry. Reusing a proof answers `replay`.
- A refresh request is signed without an access token: call `setAccessToken(undefined)` first.
- The key cannot be exported, but injected script can still sign with it.

## Check it

| Do this | Expect |
| --- | --- |
| Call a protected route with no token | 401 |
| Send a valid token as `Bearer` | 401 |
| Send the same signed request twice | 401 `replay` |
