---
title: Prueba la demo
description: Ataca una API de demostración y mira cómo reacciona la consola, con un solo comando.
sidebar:
  order: 2
---

Solo necesitas Docker.

```bash
npx @dylantovar/zero-trust-guard-cli demo
```

Levanta todo desde imágenes ya construidas, crea el usuario `ana` de la consola con una contraseña aleatoria, la muestra y abre el laboratorio de ataques. La primera vez tarda alrededor de un minuto.

| Abre | Qué haces ahí |
| --- | --- |
| `http://localhost:3000/lab` | Robar un token, repetir un request, enumerar órdenes |
| `http://localhost:3001` | Entrar como `ana`, ver el incidente y por qué ocurrió, desbloquearlo |

Usa `localhost`, no `127.0.0.1`: las pruebas DPoP firman la URL.

Detenla con `npx @dylantovar/zero-trust-guard-cli demo down`. Agrega `--wipe` para borrar también los datos.
