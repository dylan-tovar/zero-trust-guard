---
title: Benchmark
description: Qué se midió, incluida la meta que no se cumplió.
sidebar:
  order: 1
---

Medido con `purple-bench`, la herramienta del proyecto, en una laptop (Apple M2) contra la API de demostración. **Son resultados locales, no cifras de producción.**

| Métrica | Meta | Resultado |
| --- | --- | --- |
| Rechazo de replay y tokens robados | 100 % | **100 %** (40/40) |
| Detección de ráfagas y enumeración, escenarios reservados | ≥ 90 % | **100 %** (20/20) |
| Usuarios legítimos afectados | < 1 % | **0 %** (0/300) |
| Latencia que agrega el guard, p95 | < 15 ms | **2,2 ms** |
| Tiempo hasta el bloqueo, p95 | < 2 s | **4,0 s, meta no cumplida** |

Todas las filas son de [una misma corrida completa](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/current.md) del 11 de diciembre de 2026. Antes de la regla `accountEnumeration`, el tiempo hasta el bloqueo era de 5,0 s.

## Usuarios legítimos

300 usuarios simulados, y no todos prolijos: cuatro de cada diez además hacen doble clic, recargan en ráfaga, abren un link a la orden de otro o reintentan. A ninguno se le negó algo que debía recibir, y no se sirvió ningún pedido de la orden de otro usuario.

## Por qué escenarios reservados

Unos umbrales ajustados contra una prueba van a pasar esa prueba. Por eso algunos escenarios se apartaron, nunca se usaron para ajustar y se ejecutan una vez por versión.

## La meta no cumplida

Una enumeración más lenta, con lecturas válidas intercaladas, tarda más en cruzar los umbrales. Se dejó tal como se midió: ajustar contra un escenario reservado le quitaría sentido al resultado.

## Dónde se escapa un atacante

Una enumeración de 24 requests por cada combinación de ritmo y proporción de lecturas de órdenes propias, que es como un atacante se esconde entre el tráfico normal.

| Un request cada | Solo órdenes ajenas | 1 de 4 propia | 1 de 2 propia |
| --- | --- | --- | --- |
| 0,25 s | bloqueado en el request 9 | bloqueado en el 17 | detectado, sin bloqueo |
| 1 s | bloqueado en el 9 | bloqueado en el 15 | bloqueado en el 20 |
| 3 s | bloqueado en el 9 | bloqueado en el 15 | bloqueado en el 23 |
| 7 s | bloqueado en el 9 | **se escapa** | **se escapa** |
| 10 s | detectado, sin bloqueo | **se escapa** | **se escapa** |

Ir lento y mezclar lecturas legítimas le gana a los umbrales fijos.

## Repartido entre sesiones y cuentas

24 órdenes ajenas, divididas entre sesiones que corren a la vez. "Antes" es sin la regla `accountEnumeration`.

| Sesiones | Antes: órdenes probadas, sesiones bloqueadas | Ahora, una cuenta | Ahora, una cuenta distinta cada una |
| --- | --- | --- | --- |
| 1 | 8, 1 de 1 | 8, 1 de 1 | (igual que una cuenta) |
| 2 | 16, 2 de 2 | 16, 2 de 2 | 16, 2 de 2 |
| 3 | 24, ninguna | 20, 1 de 3 | 24, ninguna |
| 4 | 24, ninguna | 18, 3 de 4 | 24, ninguna |
| 6 | 24, ninguna | 24, ninguna a tiempo | 24, ninguna |

Con seis sesiones de una misma cuenta la regla se activa en las seis, pero cada una tenía solo cuatro requests para mandar y terminó antes de que llegara el bloqueo: el motor puntúa después de responder, no antes. Con cuentas distintas, cuatro sesiones o más no generan ningún incidente.

## Qué no se midió

Todo el tráfico simulado sale de una sola IP, así que no se cubre un atacante que rota direcciones. Cada variante de las dos tablas de arriba se ejecutó una vez.

Reportes completos (en inglés): [docs/bench](https://github.com/dylan-tovar/zero-trust-guard/tree/main/docs/bench).
