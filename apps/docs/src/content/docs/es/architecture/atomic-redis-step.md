---
title: Un paso atómico en Redis
description: Por qué las comprobaciones con estado corren en un solo script de Lua.
sidebar:
  order: 2
---

Bloqueos, replay, límite de tasa y puntaje se comprueban con un solo script de Lua (`adapters/guard-script.ts`).

## El problema que resuelve

Hecha con comandos separados, la protección contra replay tiene una condición de carrera:

1. El request A pregunta "¿ya se usó este `jti`?" y le responden que no.
2. Una copia, el request B, pregunta lo mismo y también le responden que no.
3. Los dos lo escriben. Los dos pasan.

Redis ejecuta un script sin intercalar otros comandos, así que la comprobación y la escritura no se pueden separar.

## Qué hace, en orden

1. ¿Está bloqueada la dirección?
2. ¿Está bloqueada la sesión?
3. ¿Ya se usó esta prueba?
4. Cuenta el request. ¿Superó el límite?
5. Recuerda la prueba.
6. Lee el puntaje, el heartbeat del motor y las restricciones de la cuenta.

Se detiene en el primer rechazo.

## El costo

Las claves que toca quedarían en nodos distintos en Redis Cluster, así que **solo se admite una instancia de Redis**.
