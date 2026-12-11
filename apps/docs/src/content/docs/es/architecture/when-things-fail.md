---
title: Cuando algo falla
description: Qué pasa cuando Redis o el motor de riesgo no están disponibles.
sidebar:
  order: 3
---

Toda capa de seguridad tiene que responder de antemano una pregunta: si no puede comprobar, ¿deja pasar el request (**fail open**) o lo rechaza (**fail closed**)? Abrir favorece la disponibilidad; cerrar, la seguridad.

Con el valor por defecto, `onEngineDown: 'fail-closed-sensitive'`:

| Ruta | Redis caído | Motor de riesgo caído |
| --- | --- | --- |
| `@Public()` | Pasa, marcado como `degraded` | Pasa |
| Sin decorador | 503 `redis_unavailable` | Pasa |
| `@MinTrustScore(n)` | 503 `redis_unavailable` | 503 `engine_down`, si la sesión no tiene un puntaje guardado |

`observe` nunca rechaza. `rate-limit` no usa el puntaje, así que la caída del motor no lo afecta.

Con `onEngineDown: 'fail-open'`, los requests pasan en ambos casos y se marcan como `degraded`.

## Cómo sabe el guard que el motor está caído

El motor escribe una clave de heartbeat en Redis. Una sesión sin puntaje cuenta como 100 **solo mientras ese heartbeat está vivo**. Sin él, "sin puntaje" podría significar simplemente que nadie está mirando.

Una cuenta restringida conserva su tope incluso así: si el tope no alcanza para la ruta, el request se rechaza.

:::caution
Sin el motor de riesgo no hay heartbeat, así que el valor por defecto responde 503 en toda ruta con puntaje mínimo. Usa `fail-open` hasta que lo tengas en marcha.
:::
