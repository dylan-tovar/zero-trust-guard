---
title: Protección contra replay
description: Por qué una prueba válida se acepta una sola vez.
sidebar:
  order: 4
---

Una firma demuestra quién hizo un request. No demuestra que el request sea **nuevo**. Quien capture un request, con token y prueba incluidos, podría enviarlo otra vez.

## Dos límites que trabajan juntos

| Límite | Por defecto | Qué cubre |
| --- | --- | --- |
| Ventana de tiempo sobre `iat` | ±60 segundos | Una prueba más vieja se rechaza directamente |
| Memoria de los `jti` usados | 150 segundos | Una prueba dentro de la ventana se acepta una sola vez |

La memoria tiene que durar más que la ventana. Si se olvidara un `jti` mientras su prueba sigue vigente, podría usarse de nuevo.

Los 60 segundos son un punto de partida, no un valor medido: alcanzan para un cliente con el reloj algo desviado y son lo bastante cortos para que una prueba capturada no viva mucho. Cámbialo con `dpop.iatToleranceSeconds` y mantén `dpop.jtiTtlSeconds` en al menos el doble.

## El orden importa

El `jti` se escribe en Redis solo **después** de que la firma y todos los demás campos pasan. Así, los requests inválidos no pueden llenar Redis de claves.

La comprobación y la escritura ocurren en [un solo paso atómico](/zero-trust-guard/es/architecture/atomic-redis-step/), así que dos copias del mismo request que lleguen a la vez no pueden pasar las dos.

La protección contra replay solo funciona en modo `full`, porque los otros modos no exigen prueba.
