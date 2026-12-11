---
title: DPoP
description: Qué contiene una prueba DPoP y cada comprobación que hace el guard.
sidebar:
  order: 3
---

DPoP (Demonstrating Proof of Possession, [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449)) obliga al cliente a demostrar, en cada request, que tiene la clave privada a la que está atado su token.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant G as Guard
    participant R as Redis
    C->>G: Authorization: DPoP token, DPoP: prueba
    G->>G: Verifica el access token
    G->>G: Verifica la prueba contra el token
    G->>R: ¿Ya se usó esta prueba?
    R-->>G: No, la recuerdo
    G-->>C: El request llega a tu controlador
```

## Por qué DPoP y no mTLS

Los dos atan un token a una clave, así que un token robado no sirve por sí solo. Se diferencian en **dónde** demuestra el cliente que tiene la clave: [mTLS](https://www.rfc-editor.org/rfc/rfc8705) lo hace una vez, al abrir la conexión, con un certificado de cliente; DPoP lo hace en cada request, con una firma en un header.

| | mTLS | DPoP |
| --- | --- | --- |
| Certificados | Hay que emitirlos, renovarlos y revocarlos | Ninguno: el cliente genera su propia clave |
| Navegadores | Incómodo: el usuario tiene que instalar o elegir un certificado | Funciona con WebCrypto |
| Proxies y balanceadores | Quien termina TLS tiene que pasarle el certificado a tu app | Un header común, que pasa sin más |
| Replay | Lo cubre la conexión TLS | Hay que [comprobarlo](/zero-trust-guard/es/concepts/replay/) |
| Costo por request | Nada extra después del handshake | Verificar una firma y consultar Redis |
| Encaja mejor en | Servidor a servidor | Aplicaciones web y móviles |

Zero-Trust Guard es una librería que agregas a una API de NestJS existente. mTLS te pediría mantener una infraestructura de certificados y reconfigurar tu proxy; DPoP te pide instalar un paquete. El precio es la protección contra replay, que el guard resuelve por ti.

## Qué hay dentro de una prueba

Una prueba es un JWT corto y firmado, creado para un solo request. Su header lleva la clave pública.

| Campo | Dice | El guard la rechaza cuando | Evita |
| --- | --- | --- | --- |
| `typ` | "Soy una prueba DPoP" | No es `dpop+jwt` | Hacer pasar otro JWT por una prueba |
| `jwk` | La clave pública | Falta, o contiene material de clave privada | Clientes mal hechos o que filtran la clave |
| `htm` | Método HTTP | No coincide con el request | Reutilizar una prueba de `GET` en un `POST` |
| `htu` | URL sin query | No coincide con tu origen público más la ruta | Reutilizar una prueba en otro endpoint o servidor |
| `iat` | Cuándo se creó | Se desvía más de 60 segundos | Usar una prueba vieja capturada |
| `ath` | Hash del access token | No coincide con el token enviado | Combinar una prueba con otro token |
| `jti` | Id único | Falta, supera los 256 caracteres o [ya se usó](/zero-trust-guard/es/concepts/replay/) | Replay |

Por último, la huella de `jwk` tiene que ser igual al `cnf.jkt` del token. Si no lo es, la respuesta es `dpop_mismatch`; cualquier otro fallo de la prueba es `invalid_dpop`. Un `jti` repetido es `replay`.

## Por qué `htu` ignora los headers del request

El guard construye la URL esperada con el `publicOrigin` que configuras, nunca con `Host` ni `X-Forwarded-*`. El cliente controla esos headers, así que confiar en ellos le dejaría elegir contra qué se compara su prueba. Además, la comprobación sigue siendo correcta detrás de un proxy.

:::tip
Si en producción todas las pruebas fallan con `invalid_dpop`, comprueba que `publicOrigin` sea exactamente el origen que firman tus clientes.
:::
