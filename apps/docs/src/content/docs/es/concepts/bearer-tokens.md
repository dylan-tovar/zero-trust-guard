---
title: Por qué un token Bearer no alcanza
description: La debilidad de los tokens bearer y qué cambia al atar un token a una clave.
sidebar:
  order: 2
---

`Bearer` significa justamente eso: quien lo **porta** puede usarlo. Funciona como el dinero en efectivo. La API no puede distinguir al dueño de alguien que lo copió de un log, un proxy o una extensión del navegador.

## Acortar la vida ayuda, pero no lo resuelve

Un token que expira en cinco minutos limita el daño a cinco minutos. Dentro de esa ventana, el ladrón sigue siendo indistinguible del usuario.

## Atar el token a una clave

En lugar de efectivo, piensa en una tarjeta que pide firma cada vez:

1. El cliente crea un par de claves. La clave privada nunca sale de él.
2. En el login, el servidor escribe en el token la huella de la clave pública (`cnf.jkt`).
3. En cada request, el cliente firma una pequeña prueba con la clave privada.
4. El servidor comprueba que la prueba la firmó la clave que nombra el token.

Ahora copiar el token no sirve de nada sin la clave privada. Eso es [DPoP](/zero-trust-guard/es/concepts/dpop/).

## Dónde guarda la clave el navegador

`localStorage` solo guarda texto, así que cualquier script de la página puede leer una clave guardada ahí y copiarla a otra máquina.

IndexedDB puede guardar el objeto `CryptoKey` tal cual. `DpopClient.persistent()` lo crea como no extraíble: tu código puede firmar con él, pero ningún script puede leer sus bytes. Además, sobrevive a las recargas de la página.

```ts
import { DpopClient } from '@dylantovar/zero-trust-guard/client';

const client = await DpopClient.persistent({ name: 'my-app' });
```

Esto no protege contra XSS: un script inyectado puede firmar requests mientras se ejecuta en tu página. Lo que no puede es llevarse la clave.

## Buenas y malas prácticas

| Haz | No hagas |
| --- | --- |
| Mantener la clave privada como no extraíble, como hace `DpopClient` por defecto | Guardar una clave privada donde los scripts puedan leer sus bytes |
| Enviar un token atado con el esquema `DPoP` | Aceptar un token atado como `Bearer`. El guard lo rechaza, porque anularía la atadura |
| Seguir comprobando la propiedad en tus controladores | Tratar una prueba válida como permiso para leer cualquier registro |
