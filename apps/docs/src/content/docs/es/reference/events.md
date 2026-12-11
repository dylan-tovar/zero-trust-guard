---
title: Eventos
description: Lo que reporta el guard por cada request.
sidebar:
  order: 4
---

Un registro por request, aceptado o rechazado. Nunca contiene tokens ni pruebas.

| Campo | Significado |
| --- | --- |
| `ts` | Fecha y hora en ISO 8601 |
| `mode` | Modo vigente |
| `method`, `path`, `route` | El request. `path` no lleva query; `route` es la plantilla, como `/orders/:id` |
| `decision`, `reason` | `allow` o `reject`, y por qué |
| `would_reject`, `would_reject_reason` | Falló una comprobación que este modo no aplica |
| `degraded` | Se permitió solo porque la política es fail open |
| `route_kind` | `public`, `low-risk` o `sensitive` |
| `sid`, `sub`, `ip`, `userAgent` | Quién. `sub` solo en modo `full` |
| `jkt` | Huella de la clave, cuando la prueba fue válida |
| `auth_scheme` | `dpop`, `bearer`, `none` u `other` |
| `status`, `latencyMs` | La respuesta (Express y Fastify) |
| `eventId`, `sdkVersion` | Para deduplicar y depurar |

## Tu propio receptor

```ts
const sink: EventSink = {
  emit(event) {
    // envíalo a donde quieras; nunca lances un error en el camino del request
  },
};

ZeroTrustModule.forRoot({ redis, eventSink: sink });
```

Definir `eventSink` reemplaza al de por defecto, así que los eventos dejan de llegar al motor de riesgo.
