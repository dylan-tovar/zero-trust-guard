# PRD 5: purple-bench

Dec 5, 2026 · @Dylan

purple-bench es el banco de pruebas que mide detección, falsos positivos y latencia contra la API demo propia (v0.4). Deriva de Doc.

## Propósito y límites de uso

`purple-bench` convierte «creo que funciona» en números: cuántos ataques se detectaron, cuánto tardó el bloqueo y a cuántos usuarios legítimos se bloqueó. Es un banco de pruebas de este proyecto, no una herramienta de pentesting general.

**Incluye**

- Generador de tráfico legítimo con usuarios simulados.
- Simuladores de cinco abusos definidos: token sin clave, replay, firma alterada, ráfagas y enumeración.
- Recolector de marcas de tiempo y reporte.

**Límites**

- Solo apunta a la API demo propia: el destino debe estar en una lista de permitidos configurada, y cualquier otro se rechaza.
- No explota vulnerabilidades, no escanea ni hace fuzzing.
- No se usa contra sistemas de terceros.

## Escenarios

Los volúmenes son valores propuestos de la primera versión.

| Escenario | Qué hace | Resultado esperado |
| --- | --- | --- |
| Tráfico legítimo | 30 usuarios simulados con login y uso normal | Ninguna petición rechazada ni sesión bloqueada |
| Token sin clave | Usa un access token ajeno sin su clave DPoP | 401 inmediato |
| Replay | Reenvía una prueba DPoP ya usada | 401 por `jti` repetido |
| Firma alterada | Modifica la prueba o su contexto (método, URL) | 401 |
| Ráfaga | Unas 120 peticiones en 4 s con una sesión válida | 429 y, si persiste, puntaje bajo y bloqueo |
| Enumeración | Usuario válido recorre `/orders/1`, `/orders/2`… | Acceso negado por propiedad, puntaje a la baja y bloqueo |

Cada escenario tiene un identificador, una semilla y una configuración guardada, para repetir la corrida.

## Métricas y cómo se miden

Cada petición lleva marcas de tiempo en sus etapas: petición, evento, evaluación y bloqueo. Las metas son propuestas del PRD global.

| Métrica | Definición | Meta |
| --- | --- | --- |
| Rechazo de replay y token sin clave | Rechazos 401 sobre intentos de esos escenarios | 100 % |
| Detección de ráfagas y enumeración | Corridas con alerta o bloqueo sobre corridas totales | ≥ 90 % en escenarios reservados |
| Falsos positivos | Usuarios legítimos con algún rechazo o bloqueo indebido sobre el total | < 1 % |
| Latencia añadida por el SDK | p95 con SDK menos p95 sin SDK, misma ruta y mismo equipo | < 15 ms en local |
| Tiempo hasta el bloqueo | p95 desde el primer evento anómalo hasta el primer rechazo por bloqueo | < 2 s |

Los resultados son de un entorno de prueba y se presentan como tales.

## Escenarios de ajuste y reservados

Quien escribe los ataques también escribe las reglas, así que detectar el 100 % de lo conocido dice poco. Para que la medición valga, los escenarios se dividen en dos grupos.

- **De ajuste:** se usan para calibrar pesos y umbrales.
- **Reservados:** variantes con otro ritmo, volumen y orden que nunca se usan para ajustar. Se corren al final de cada versión.

Si un escenario reservado se usa para ajustar, deja de ser reservado y se crea otro.

También se incluye una enumeración lenta, por debajo de los umbrales. Se espera que se escape, y se documenta como falso negativo conocido.

1. Medir una línea base antes de ajustar.
2. Ajustar con los escenarios de ajuste.
3. Correr los reservados una vez.
4. Reportar antes y después, con la configuración usada.

## Reporte y requisitos

Un solo comando (por ejemplo `pnpm bench run`, nombre propuesto) levanta los escenarios y genera el reporte en JSON y Markdown. Cada reporte incluye:

- Las cinco métricas, con su meta y si se cumplió.
- Resultados por escenario, separando ajuste y reservados.
- La configuración usada: versión del SDK y del motor, pesos, umbrales, semilla y modo.
- Una tabla de antes y después de ajustar umbrales.
- Los falsos negativos conocidos.

| ID | Requisito | Se acepta cuando | Prioridad |
| --- | --- | --- | --- |
| PT-01 | Tráfico legítimo y ataques: token sin clave, replay, firma alterada, ráfagas, enumeración | Cada escenario corre de forma repetible con la misma semilla | P0 |
| PT-02 | Reporte JSON y Markdown con métricas y configuración usada | Un comando genera el reporte con las cinco métricas | P0 |
| PT-03 | Lista de destinos permitidos | Apuntar a un host no permitido aborta antes de enviar tráfico | P0 |
| PT-04 | Escenarios de ajuste y reservados separados | El reporte muestra ambos grupos por separado | P0 |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Métricas infladas por ataques propios | Escenarios reservados y falsos negativos documentados |
| La latencia depende de la máquina | Medir con y sin SDK en el mismo equipo y publicar la configuración |
| Que se use contra sistemas ajenos | Lista de destinos permitidos y aborto ante cualquier otro host |
| Resultados de laboratorio presentados como producción | El reporte y el README los marcan como entorno de prueba |

## Preguntas abiertas

- [ ] ¿Se escribe el generador de carga en TypeScript o se usa una herramienta existente?
- [ ] ¿Cuántos usuarios y qué duración tiene una corrida completa?
- [ ] ¿Qué variantes forman los escenarios reservados?
