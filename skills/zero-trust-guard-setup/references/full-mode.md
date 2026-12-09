# Moving to `full`

`full` rejects every non-public request without a DPoP-bound token and a fresh proof. All gates must pass first.

## Gates

| Gate | Requirement |
| --- | --- |
| Token signing | Asymmetric (default `ES256`). HS256 is not accepted |
| Token claims | `cnf.jkt` (the client's key thumbprint), `sid`, `iss`, `aud`, short `exp` |
| Existing auth | Accepts `Authorization: DPoP <token>`. A Passport `fromAuthHeaderAsBearerToken()` strategy rejects it: use `ExtractJwt.fromAuthHeaderWithScheme('DPoP')` |
| Every client | Web, mobile, server-to-server and scripts all sign proofs. One that cannot must stay on `@Public()` routes with its own authentication |
| `publicOrigin` | Exactly the origin clients call. Never taken from `Host` |
| CORS | Allows the `Authorization` and `DPoP` request headers |
| Engine | Running, or `onEngineDown: 'fail-open'` chosen knowingly: the default answers `503` on `@MinTrustScore` routes without a heartbeat |

## Server

```ts
ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url },
  publicOrigin: 'https://api.example.com',
  accessToken: { issuer, audience, key }, // public key, JWK or createRemoteJWKSet(url) from `jose`
});
```

No issuer that binds tokens? `@dylantovar/zero-trust-guard/tokens` provides `TokenIssuerModule` and `issueForProof(proof, { method, htu, sub })`; call it only after checking the credentials.

## Client

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.persistent({ name: 'my-app' }); // browser; Node uses DpopClient.create()
const res = await client.fetch(`${origin}/auth/login`, { method: 'POST', headers, body });
client.setAccessToken((await res.json()).access_token);
await DpopClient.forget({ name: 'my-app' }); // on logout
```

- The access token is not stored by the client.
- A refresh request is signed without an access token: call `setAccessToken(undefined)` first.
- The key cannot be exported, but injected script can still sign with it.

## Rollout

Deploy clients that already send proofs while the server is in `rate-limit` (it ignores them), then switch the server. Keep the previous mode as the rollback.
