# PRD 3: Motor de riesgo y auditoría

Dec 5, 2026 · @Dylan

El motor es el servicio sin interfaz que recibe eventos, calcula el puntaje, bloquea y audita (v0.2). Deriva de Doc.

## Alcance y responsabilidades

El motor es el analista del sistema: trabaja en segundo plano, nunca en el camino de la petición. Corre como servicio aparte, sin interfaz.

| Responsabilidad | Qué hace |
| --- | --- |
| Recibir | Ingiere eventos NDJSON del SDK, los valida y descarta duplicados |
| Puntuar | Aplica reglas en ventanas de tiempo y calcula el puntaje 0–100 por sesión |
| Aplicar | Escribe puntaje y bloqueos en Redis; revoca sesiones críticas |
| Registrar | Guarda incidentes y auditoría en PostgreSQL |
| Avisar | Envía un webhook con las reglas que causaron la acción |
| Publicar vida | Mantiene el heartbeat en Redis |

**No incluye:** interfaz web (PRD 4), límites en línea (los aplica el SDK), machine learning. La API interna para la consola es de v0.3 y se describe en el PRD 4.

## Ingesta

El SDK envía lotes NDJSON: una línea JSON por evento, autenticados con la clave del motor y por red interna. El motor valida cada línea contra el esquema; las inválidas se rechazan y se cuentan.

```json
{"eventId":"e_7f3a","ts":"2026-12-05T15:00:01Z","sid":"s_81","ip":"203.0.113.7","method":"GET","route":"/orders/:id","path":"/orders/42","status":403,"reason":"not_owner","latencyMs":12}
```

| Campo | Descripción |
| --- | --- |
| `eventId` | Identificador único; permite descartar duplicados |
| `ts` | Marca de tiempo del SDK |
| `sid` | Sesión; ausente si la petición no pasó la autenticación |
| `ip` | Dirección de origen |
| `userAgent` | Agente de usuario |
| `method`, `route`, `path` | Plantilla de ruta y ruta real |
| `status`, `reason` | Resultado y código de razón del SDK |
| `jkt` | Huella de la clave de la prueba DPoP, si la hay |
| `latencyMs` | Duración de la petición |
| `mode`, `sdkVersion` | Modo activo y versión del SDK |

El evento nunca incluye tokens, pruebas DPoP completas ni contraseñas. El SDK emite el evento tanto si acepta como si rechaza la petición.

## Reglas y puntaje

Cada sesión empieza en 100 y pierde puntos por reglas visibles y explicables: el motor guarda qué regla restó puntos y cuándo. Los pesos son valores iniciales; se calibran con `purple-bench` y viven en `policies`.

| Regla | Señal | Puntos iniciales |
| --- | --- | --- |
| Replay | `jti` repetido o prueba rechazada por reutilización | −50 |
| Enumeración | Muchos 403/404 sobre recursos distintos en una ventana | −30 |
| Fallos repetidos | Racha de respuestas de error de una sesión | −20 |
| Cambio de red | Cambio brusco de IP o agente dentro de una sesión | −10 |

El tamaño de cada ventana y el número de eventos que dispara una regla también están en `policies`.

- **Decisión por ruta.** Cada ruta pide su puntaje mínimo (por ejemplo 30, 50 o 70). Una sesión con 50 puede leer, pero no transferir.
- **Bloqueo.** Por debajo del umbral de bloqueo (propuesta: 20) el motor bloquea y revoca la sesión.
- **Recuperación.** El puntaje sube gradualmente sin señales nuevas. Una sesión revocada no se recupera.
- **Ventanas.** Se mantienen en Redis o en memoria con expiración.

## Bloqueo, revocación y datos

Al cruzar el umbral, el motor escribe `block:sid:{sid}` en Redis y marca la sesión como revocada en PostgreSQL. Un bloqueo temporal vence por su TTL; uno de revocación dura al menos lo que vive el refresh token (propuesta). El SDK lo ve en la petición siguiente.

**Redis**

| Clave | Escribe el motor |
| --- | --- |
| `score:sid:{sid}` | Puntaje actual, con TTL renovado mientras la sesión viva |
| `block:sid:{sid}`, `block:ip:{ip}` | Bloqueos |
| `engine:heartbeat` | Latido periódico con TTL corto |

**PostgreSQL**

| Tabla | Campos principales |
| --- | --- |
| `policies` | Versión, reglas, pesos, umbrales, autor y fecha |
| `sessions` | `sid`, usuario, estado, fecha y motivo de revocación |
| `incidents` | `sid`, IP, puntaje, reglas que restaron puntos, acción y marca de tiempo |
| `audit_log` | Orden, fecha, actor, acción, contenido, `prev_hash` y `hash` |

## Auditoría y alertas

Cada registro de `audit_log` incluye el hash del anterior:

```text
hash = SHA-256(prev_hash + contenido canónico del registro)
```

Los registros se escriben en orden y uno por uno, con un primer registro de arranque. Verificar recorre la cadena y recalcula cada hash; alterar o borrar un registro rompe todos los siguientes.

Quien controla la base podría recalcular toda la cadena, así que el último hash se copia periódicamente fuera de PostgreSQL. La verificación compara la cadena con esa copia.

**Webhook.** Al bloquear, el motor envía un aviso con el incidente, la sesión, el puntaje, las reglas que restaron puntos, la acción y la hora. Va firmado con una clave compartida (propuesta) y se reintenta un número limitado de veces.

## Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Prioridad |
| --- | --- | --- | --- |
| RSK-01 | Validar el esquema y descartar duplicados por `eventId` | Un evento repetido no cambia el puntaje; una línea inválida se cuenta y se rechaza | P0 |
| RSK-02 | Reglas de replay, enumeración, fallos repetidos y cambio de red | Cada regla baja el puntaje con los eventos de su escenario y guarda su motivo | P0 |
| RSK-03 | Puntaje 0–100, recuperación gradual y heartbeat | Sin señales nuevas el puntaje sube; sin motor el heartbeat expira | P0 |
| RSK-05 | Bloquear y revocar sesiones críticas | Bajo el umbral hay bloqueo en Redis y sesión revocada; una revocada no se recupera | P0 |
| AUD-01 | Auditoría con `prev_hash` y anclaje externo del último hash | Alterar un registro hace fallar la verificación | P0 |
| AUD-02 | Alerta por webhook con las reglas que la causaron | Un bloqueo envía un aviso firmado con sus reglas | P1 |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Una inundación de eventos oculta el ataque real | Ingesta autenticada y contador de eventos perdidos |
| Bloquear por IP castiga a muchos usuarios tras el mismo NAT | Bloqueo principal por sesión; la IP solo en casos graves |
| Falsos positivos | Lista de permitidos, recuperación gradual y desbloqueo desde la consola |
| Quien controle la base recalcula la cadena de hashes | Anclar el último hash fuera de PostgreSQL |

## Preguntas abiertas

- [ ] ¿Dónde se ancla el último hash de auditoría?
- [ ] ¿Qué tamaño de ventana y qué número de eventos disparan cada regla al principio?
- [ ] ¿Se procesa en memoria con Redis como respaldo o todo en Redis?
