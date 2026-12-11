---
title: Puntaje de confianza
description: Cómo el motor de riesgo convierte el comportamiento en un número, y qué exige cada ruta.
sidebar:
  order: 6
---

Cada sesión empieza en **100**. El comportamiento sospechoso resta puntos, el tiempo sin incidentes los devuelve, y cada ruta dice cuántos necesita.

```ts
@MinTrustScore(70)
@Post('transfers')
transfer() {}
```

Una sesión en 50 todavía puede leer, pero no transferir. Esa es la ventaja de un puntaje frente a un sí o no: la respuesta es proporcional al riesgo de la acción.

## Por qué reglas y no machine learning

Un detector de anomalías aprende cómo es el tráfico normal y marca lo que se desvía. Puede detectar ataques que nadie previó. Este proyecto usa reglas fijas, por dos razones:

- **No hay tráfico de producción con qué entrenar.** Un modelo es tan bueno como los datos de los que aprendió.
- **Un bloqueo tiene que poder explicarse.** El operador necesita ver por qué se bloqueó una sesión para decidir si lo levanta. Una regla lo dice con exactitud: "8 rutas distintas rechazadas en 60 segundos".

El precio: quien conozca los umbrales puede quedarse por debajo.

## Reglas por defecto

| Regla | Se activa cuando | Puntos |
| --- | --- | --- |
| `replay` | Se reutiliza una prueba | 50 |
| `enumeration` | 8 rutas distintas responden 403 o 404 en 60 s | 60 |
| `repeatedFailures` | 8 errores de cliente seguidos, sin ningún éxito entre medio | 25 |
| `rateAbuse` | Se alcanza el límite de tasa 10 veces en 60 s | 65 |
| `accountEnumeration` | 12 rutas distintas responden 403 o 404 en 60 s sumando todas las sesiones de un usuario; solo pierden puntos las sesiones con 3 o más propias | 85 |
| `networkChange` | La sesión cambia de IP o de user agent | 10 |

Cada regla se activa **una vez por sesión y ventana**, así que una ráfaga resta sus puntos una sola vez, no una por request. Los errores del servidor (5xx) nunca se le cargan a la sesión.

## Bloqueo y recuperación

Por debajo de **20** la sesión se bloquea y se revoca. Con los valores por defecto, eso requiere dos señales: por ejemplo, enumeración (60) más fallos repetidos (25) deja 15. Una sola señal solo baja el puntaje.

Sin señales nuevas, una sesión recupera **5 puntos por minuto**. Una sesión revocada no se recupera; un operador puede liberarla.

## Lo que se paga

- Un cliente legítimo que reintenta a ciegas contra el límite de tasa termina con la sesión bloqueada.
- Un atacante lo bastante lento se queda por debajo de los umbrales. Hay un [caso documentado](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/known-false-negative.md) (en inglés).

Los valores por defecto se calibraron con el [banco de pruebas](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/README.md) del proyecto, no con tráfico de producción. Compruébalos contra el tuyo.
