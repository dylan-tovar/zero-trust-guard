---
title: Marca tus rutas
description: Indícale al guard qué rutas son públicas y cuáles son sensibles.
sidebar:
  order: 5
---

```ts
import { MinTrustScore, Public } from '@dylantovar/zero-trust-guard';

@Public()                    // no pide credenciales, pero tiene límite de tasa y se puede bloquear
@Post('login') login() {}

@Get('products') list() {}   // sin decorador: riesgo bajo

@MinTrustScore(70)           // sensible: necesita un puntaje de confianza de 70 o más
@Post('transfers') transfer() {}
```

## Cómo elegir

| Pregunta | Márcala con |
| --- | --- |
| ¿Tiene que poder llegar alguien sin token? | `@Public()` |
| ¿Un abuso movería dinero, expondría datos personales o cambiaría credenciales? | `@MinTrustScore(n)` |
| Cualquier otro caso | Nada |

Cuanto más daño pueda hacer una ruta, más alto el número. Con las [reglas por defecto](/zero-trust-guard/es/concepts/trust-score/), una sesión a la que se detectó enumerando queda en 40, así que ya no llega a una ruta que pide 70.

:::caution
`@Public()` no significa sin protección, y no poner decorador no reemplaza la autorización: tu controlador sigue teniendo que comprobar quién es dueño del recurso.
:::

Siguiente: [sube un modo a la vez](/zero-trust-guard/es/guides/rollout/).
