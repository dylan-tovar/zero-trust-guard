---
title: La vida de un request
description: Las comprobaciones que atraviesa cada request, en orden, y por qué en ese orden.
sidebar:
  order: 1
---

Toda la decisión vive en un solo lugar: `packages/guard-sdk/src/domain/pipeline.ts`.

```mermaid
flowchart TD
    A[Request] --> B["1. Pre-límite por IP, en memoria"]
    B --> C["2. Token y prueba DPoP"]
    C --> D["3. Redis: bloqueos, replay, límite"]
    D --> E["4. Puntaje de confianza"]
    E --> F[Tu controlador]
```

Cualquier paso puede rechazar el request, y los siguientes ya no se ejecutan. El paso 2 solo ocurre en modo `full` y en rutas no públicas; el paso 4, solo en rutas sensibles.

## Primero lo más barato

| Paso | Costo | Por qué ahí |
| --- | --- | --- |
| 1. Pre-límite por IP | Una búsqueda en un mapa | Una avalancha se rechaza antes de cualquier criptografía |
| 2. Token y prueba | Verificar firmas, sin red | Los requests inválidos nunca crean claves en Redis |
| 3. Redis | Un viaje de ida y vuelta | Todo lo que tiene estado, de una vez |
| 4. Puntaje | Ninguno, vino en el paso 3 | Solo importa en rutas sensibles |

## Un pipeline, tres modos

Los modos no usan código distinto. Cada comprobación fallida pasa por la misma función, que **rechaza** o solo **registra** el fallo como `would_reject`.

| Comprobación | `observe` | `rate-limit` | `full` |
| --- | --- | --- | --- |
| Límites y bloqueos | registra | aplica | aplica |
| Token, prueba, replay | se omite | se omite | aplica |
| Puntaje de confianza | registra | se omite | aplica |

Esto es lo que hace honesta la adopción gradual: lo que registra `observe` sale de la misma lógica que después va a rechazar.
