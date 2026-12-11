---
title: Despliega sin sorpresas
description: Pasa de observe a full sin rechazar a usuarios legítimos.
sidebar:
  order: 1
---

Activar la seguridad estricta de golpe es la forma de tirar abajo tu propia API. Sube un modo a la vez.

| Paso | Modo | ¿Cambian los clientes? |
| --- | --- | --- |
| 1 | `observe` | No |
| 2 | `rate-limit` | No |
| 3 | `full` | **Sí** |

## No adivines, mide

El guard cuenta lo que rechazaría cada modo más estricto.

```bash
npx @dylantovar/zero-trust-guard-cli readiness
```

Indica, paso por paso, si es seguro avanzar y qué rutas lo impiden. `UNKNOWN` significa que todavía no hay datos suficientes. Nunca lo leas como seguro.

Para ver los requests exactos, pon `eventStream: {}` en las opciones y luego:

```bash
npx @dylantovar/zero-trust-guard-cli events --would-reject
```

## Antes de `rate-limit`

Si estás detrás de un proxy, configura primero la confianza en el proxy. Si no, todos los usuarios comparten una IP y llegan juntos al límite.

## Antes de `full`

Despliega los clientes que ya envían pruebas mientras el servidor sigue en `rate-limit`, que las ignora. Después cambia el servidor. Conserva el modo anterior como vuelta atrás.

Siguiente: [activa el modo full](/zero-trust-guard/es/guides/full-mode/).
