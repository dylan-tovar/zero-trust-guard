---
title: Activa el modo full
description: Qué necesitan el servidor, tu login y tus clientes.
sidebar:
  order: 2
---

`full` rechaza todo request no público que no traiga un token atado con DPoP y una prueba nueva.

## Comprueba esto primero

| Requisito | Detalle |
| --- | --- |
| Firma del token | Asimétrica (`ES256` por defecto). No se acepta HS256 |
| Claims del token | `cnf.jkt`, `sid`, `iss`, `aud` y un `exp` corto |
| Autenticación existente | Acepta `Authorization: DPoP <token>`. En Passport usa `ExtractJwt.fromAuthHeaderWithScheme('DPoP')` |
| Todos los clientes | Web, móvil, servidores y scripts firman pruebas |
| CORS | Permite los headers `Authorization` y `DPoP` |
| Motor de riesgo | En marcha, o `onEngineDown: 'fail-open'` elegido [a conciencia](/zero-trust-guard/es/architecture/when-things-fail/) |

## 1. La API verifica los tokens

```ts
import { createRemoteJWKSet } from 'jose';

ZeroTrustModule.forRoot({
  mode: 'full',
  redis: { url: process.env.REDIS_URL! },
  publicOrigin: 'https://api.example.com', // el origen al que llaman tus clientes
  accessToken: {
    issuer: 'https://auth.example.com',
    audience: 'my-api',
    key: createRemoteJWKSet(new URL('https://auth.example.com/jwks')),
  },
  onEngineDown: 'fail-open', // hasta que tengas el motor de riesgo
});
```

## 2. Tu login emite tokens atados

Si tu proveedor de identidad no puede, el SDK incluye un emisor:

```ts
// desde '@dylantovar/zero-trust-guard/tokens'
TokenIssuerModule.forRoot({ issuer, audience, key: privateKey });
```

```ts
@Public() @Post('auth/login')
async login(@Headers('dpop') proof: string) {
  // primero comprueba las credenciales
  const t = await this.issuer.issueForProof(proof, { method: 'POST', htu: `${origin}/auth/login`, sub: user.id });
  return { access_token: t.accessToken, token_type: t.tokenType, expires_in: t.expiresIn };
}
```

¿Ya usas Keycloak? Mira [Keycloak](/zero-trust-guard/es/guides/keycloak/).

## 3. Tus clientes firman cada request

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.persistent({ name: 'my-app' }); // navegador; en Node usa DpopClient.create()
const res = await client.fetch(`${origin}/auth/login`, { method: 'POST', headers, body });
client.setAccessToken((await res.json()).access_token);
await client.fetch(`${origin}/products`);

await DpopClient.forget({ name: 'my-app' }); // al cerrar sesión
```

- Firma de nuevo en cada reintento. Reutilizar una prueba responde `replay`.
- Un request de refresh se firma sin access token: llama antes a `setAccessToken(undefined)`.
- La clave no se puede exportar, pero un script inyectado igual puede firmar con ella.

## Compruébalo

| Haz esto | Espera |
| --- | --- |
| Llama a una ruta protegida sin token | 401 |
| Envía un token válido como `Bearer` | 401 |
| Envía dos veces el mismo request firmado | 401 `replay` |
