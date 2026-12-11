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
| Usuarios legítimos afectados | < 1 % | **0 %** (0/30) |
| Latencia que agrega el guard, p95 | < 15 ms | **2,05 ms** |
| Tiempo hasta el bloqueo, p95 | < 2 s | **5,0 s, meta no cumplida** |

## Por qué escenarios reservados

Unos umbrales ajustados contra una prueba van a pasar esa prueba. Por eso algunos escenarios se apartaron, nunca se usaron para ajustar y se ejecutan una vez por versión.

## La meta no cumplida

Una enumeración más lenta, con lecturas válidas intercaladas, tarda más en cruzar los umbrales. Se dejó tal como se midió: ajustar contra un escenario reservado le quitaría sentido al resultado.

## Un falso negativo conocido

Una enumeración espaciada cada 10 segundos, con lecturas válidas, [escapa a la detección](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/known-false-negative.md). Las reglas con umbrales fijos tienen este límite.

## Qué no se midió

Todos los usuarios simulados comparten una IP, así que el benchmark no cubre el bloqueo de una dirección entre sesiones.

Reportes completos (en inglés): [docs/bench](https://github.com/dylan-tovar/zero-trust-guard/tree/main/docs/bench).
