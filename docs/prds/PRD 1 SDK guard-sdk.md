# PRD 1: SDK guard-sdk

Dec 5, 2026 · @Dylan

El SDK es el paquete npm que decide en cada petición si pasa o se rechaza (v0.1). Deriva de Doc.

## Alcance

El SDK corre dentro de la API NestJS de quien lo instala y revisa cada petición antes de que llegue al controlador. Si todo es válido la deja pasar; si no, responde 401, 403 o 429. Usuario: el desarrollador NestJS que lo integra.

**Incluye**

- Módulo, guard y decoradores de NestJS.
- Validación del access token y de la prueba DPoP.
- Anti-replay, bloqueos y límites con Redis mediante un script Lua atómico.
- Lectura del puntaje que publica el motor.
- Tres modos de adopción: `observe`, `rate-limit` y `full`.
- Emisor de eventos NDJSON (TEL-01, entra en v0.2).
- Módulo opcional de emisión de tokens y librería cliente (TOK-01).
- CLI de instalación `guard-cli`, un paquete npm aparte (sección propia más abajo).

**No incluye**

- Calcular el puntaje: lo hace el motor (PRD 3).
- Autorización de recursos: cada controlador verifica la propiedad.
- Protección DDoS ni WAF.
- Soporte para Fastify u otros frameworks.

## Interfaz pública

Los nombres son una propuesta y se fijan al construir la v0.1.

```ts
ZeroTrustModule.forRoot({
  mode: 'observe',
  redis: { url: process.env.REDIS_URL },
  riskEngine: { url: process.env.ENGINE_URL, apiKey: process.env.ENGINE_KEY },
  publicOrigin: 'https://api.miapp.com',
  sessionId: (req) => req.user?.sid,
  onEngineDown: 'fail-closed-sensitive',
})
```

| Opción | Función |
| --- | --- |
| `mode` | `observe`, `rate-limit` o `full` |
| `redis` | Conexión al estado rápido; admite un prefijo de claves propio |
| `riskEngine` | URL de ingesta y clave de autenticación del motor |
| `publicOrigin` | Origen público para construir `htu`, sin cabeceras sin verificar |
| `sessionId` | Función que extrae el `sid` de la petición |
| `onEngineDown` | Política ante caídas del motor o de Redis |
| `accessToken` | Emisor, audiencia y claves de verificación |
| `rate` | Límite y ventana de peticiones |
| `dpop` | Tolerancia de `iat` (propuesta: 60 s) y TTL de `jti` (propuesta: 150 s) |

**Decoradores**

- `@UseGuards(ZeroTrustGuard)` en un controlador o ruta, o como guard global.
- `@MinTrustScore(n)` fija el puntaje mínimo de una ruta.
- `@Public()` excluye una ruta cuando el guard es global.

**Respuestas.** Cada rechazo lleva un código de razón, por ejemplo `{ "error": "unauthorized", "reason": "replay" }`.

| Estado | Cuándo | Razones |
| --- | --- | --- |
| 401 | Credenciales inválidas | `invalid_token`, `invalid_dpop`, `dpop_mismatch`, `replay` |
| 403 | Bloqueo o puntaje bajo | `blocked`, `low_score` |
| 429 | Límite superado | `rate_limited` |
| 503 | Estado no verificable en ruta sensible | `redis_unavailable`, `engine_down` |

## Pipeline de validación

Las comprobaciones locales y baratas van antes de tocar Redis, para que pruebas inválidas no llenen Redis de `jti` basura.

1. Límite previo por IP en memoria o proxy, antes de gastar CPU en firmas.
2. Access token: firma, emisor, audiencia y vencimiento.
3. Prueba DPoP: `typ`, algoritmo permitido, firma y coincidencia con `cnf.jkt`.
4. Contexto: `htm`, `htu`, `iat` y `ath`.
5. Script Lua atómico: bloqueos, `jti`, rate limit y lectura del puntaje.
6. Comparar el puntaje con el mínimo de la ruta.
7. Ejecutar el controlador.
8. Emitir el evento, tanto si se acepta como si se rechaza.

## Comportamiento por modo

| Comprobación | `observe` | `rate-limit` | `full` |
| --- | --- | --- | --- |
| Límite por IP y sesión | Registra | Aplica (429) | Aplica |
| Bloqueos de IP y sesión | Registra | Aplica (403) | Aplica |
| Token con `cnf.jkt` y prueba DPoP | No exige | No exige | Aplica (401) |
| Anti-replay | No | No | Aplica (401) |
| Puntaje mínimo por ruta | Registra | No | Aplica (403) |
| Evento al motor | Sí | Sí | Sí |

En `observe` nada se rechaza. Cuando una petición habría sido rechazada, el evento lo marca (`would_reject`), para medir el impacto antes de activar el modo siguiente.

## DPoP, Redis y fallos

### Comprobación de la prueba DPoP

| Campo | Regla |
| --- | --- |
| `typ` | `dpop+jwt` |
| `alg` | Solo los algoritmos configurados; por defecto ES256 |
| `jwk` | Clave pública de la prueba; su huella debe ser igual a `cnf.jkt` del access token |
| Firma | Válida con esa clave |
| `htm` | Igual al método HTTP |
| `htu` | `publicOrigin` más la ruta, sin query ni fragmento |
| `iat` | Dentro de ±60 s (propuesta) |
| `ath` | Hash SHA-256 en base64url del access token |
| `jti` | No visto antes; se guarda con TTL de 150 s (propuesta), que cubre toda la ventana de `iat` |

### Script Lua

Una sola llamada comprueba bloqueos, `jti` y límite, y lee el puntaje. El replay se detecta antes de contar la petición, para no gastar la cuota de la víctima. En los modos sin DPoP se omite la clave `jti`.

```lua
-- KEYS: 1 block ip, 2 block sid, 3 jti, 4 rate, 5 score, 6 heartbeat
-- ARGV: 1 ventana (s), 2 limite, 3 ttl jti (s)
if redis.call('EXISTS', KEYS[1]) == 1 then return {'blocked_ip'} end
if redis.call('EXISTS', KEYS[2]) == 1 then return {'blocked_sid'} end
if redis.call('EXISTS', KEYS[3]) == 1 then return {'replay'} end
local n = redis.call('INCR', KEYS[4])
if n == 1 then redis.call('EXPIRE', KEYS[4], ARGV[1]) end
if n > tonumber(ARGV[2]) then return {'rate'} end
redis.call('SET', KEYS[3], '1', 'EX', ARGV[3])
local score = redis.call('GET', KEYS[5]) or ''
return {'ok', score, redis.call('EXISTS', KEYS[6])}
```

El script supone una sola instancia de Redis: en Redis Cluster todas las claves deben caer en el mismo slot, lo que queda fuera de la v1.

### Claves de Redis

| Clave | Función | Escribe |
| --- | --- | --- |
| `block:ip:{ip}`, `block:sid:{sid}` | Bloqueo temporal | Motor y consola |
| `jti:{jkt}:{jti}` | Anti-replay | SDK |
| `rate:sid:{sid}` | Contador por ventana | SDK |
| `score:sid:{sid}` | Puntaje actual | Motor |
| `engine:heartbeat` | Señal de vida del motor, TTL corto | Motor |

### Fallos

Un puntaje ausente equivale a 100 solo si el heartbeat del motor está vivo.

| Situación | Ruta sensible | Ruta de bajo riesgo | Ruta pública |
| --- | --- | --- | --- |
| Redis caído | 503 | 503 (propuesta) | Permitir y registrar |
| Motor sin heartbeat | 503 | Permitir con validación y límites | Permitir |

## Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Versión |
| --- | --- | --- | --- |
| SDK-01 | Exponer `ZeroTrustModule`, `ZeroTrustGuard`, `@MinTrustScore()` y configuración tipada | Una API de ejemplo lo registra solo con la configuración y los decoradores | v0.1 |
| SDK-02 | Validar access token y `cnf.jkt` | Un token vencido, de otro emisor o sin `cnf.jkt` devuelve 401 | v0.1 |
| SDK-03 | Validar la prueba DPoP completa | Firma alterada, `htm`, `htu`, `iat` u `ath` incorrectos devuelven 401 | v0.1 |
| SDK-04 | Rechazar `jti` repetido solo tras validar la prueba | El reenvío de una prueba usada devuelve 401; una prueba inválida no crea claves en Redis | v0.1 |
| SDK-05 | Bloqueos y rate limit atómicos con Lua | Una ráfaga concurrente supera el límite exactamente una vez por petición; un replay no consume cuota | v0.1 |
| SDK-06 | Modos `observe`, `rate-limit` y `full` | En `observe` ninguna petición se rechaza y los eventos marcan `would_reject` | v0.1 |
| SDK-07 | Configurar `sid`, rutas sensibles, origen público y política ante caídas | Detrás de un proxy la validación de `htu` usa el origen configurado | v0.1 |
| SDK-08 | Funcionar en NestJS sobre Express | Se instala y funciona en `observe` en un proyecto NestJS externo a la demo | v0.1 |
| TOK-01 | Módulo opcional de emisión de tokens y librería cliente | Un cliente de ejemplo hace login y llama a una ruta protegida en modo `full` | v0.1 (P1) |
| TEL-01 | Eventos NDJSON autenticados, con búfer acotado y contador de pérdidas | Si el motor no responde, la API sigue funcionando y las pérdidas quedan contadas | v0.2 |
| RSK-04 | Comparar el puntaje con el mínimo de la ruta | Una sesión con puntaje 50 lee `/orders/:id` y recibe 403 en `/transfers` | v0.2 |

## CLI de instalación

`guard-cli` es un comando que deja un proyecto NestJS listo para usar el SDK en modo `observe`, sin hacer los pasos a mano. Se ejecuta con `npx @dylantovar/zero-trust-guard-cli init` desde la raíz del proyecto. Es un paquete aparte (`packages/guard-cli`, `@dylantovar/zero-trust-guard-cli`) para que el SDK no cargue las dependencias de generación de archivos. Se construye en v0.1, después de que el SDK funcione.

### Qué hace

1. Comprueba que es un proyecto NestJS sobre Express y detecta el gestor de paquetes por su archivo de bloqueo.
2. Instala el SDK con ese gestor.
3. Registra `ZeroTrustModule.forRoot(...)` en el `AppModule`, en modo `observe`, con la configuración leída de variables de entorno.
4. Añade las variables a `.env.example` y, con confirmación, crea una `ENGINE_KEY` aleatoria en `.env` si falta.
5. Genera `docker-compose.zero-trust.yml`, aparte del compose del proyecto: Redis en v0.1, y motor y PostgreSQL desde v0.2; la consola desde v0.3.
6. Imprime los pasos siguientes.

### Cómo lo hace

- Los archivos nuevos (fragmento de `.env`, compose) salen de plantillas EJS, como en `nestjs-auth-kit`.
- Para modificar el `AppModule` analiza el código como árbol (por ejemplo con ts-morph), no con expresiones regulares. Si no puede hacerlo con seguridad, no toca el archivo e imprime el fragmento para pegarlo.

### Reglas de seguridad

- Es idempotente: ejecutarlo dos veces no duplica nada.
- Muestra los cambios y pide confirmación. `--dry-run` no escribe nada y `--yes` acepta sin preguntar.
- Nunca sobrescribe un archivo existente ni modifica el `docker-compose` del proyecto.
- Comprueba que `.env` esté en `.gitignore` antes de escribir allí.
- El modo por defecto es `observe`; `--mode` lo cambia.

### Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Prioridad | Versión |
| --- | --- | --- | --- | --- |
| CLI-01 | Detectar NestJS sobre Express y el gestor de paquetes | En una carpeta sin `@nestjs/core` aborta con un mensaje claro y sin cambios | P0 | v0.1 |
| CLI-02 | Instalar el SDK con el gestor detectado | Tras `init`, el `package.json` del proyecto lista el SDK | P0 | v0.1 |
| CLI-03 | Registrar el módulo en `AppModule` por árbol de código, en `observe` | El proyecto compila y arranca; con un `AppModule` inusual no se modifica y se imprime el fragmento | P0 | v0.1 |
| CLI-04 | Variables en `.env.example` y `ENGINE_KEY` en `.env` con confirmación | Una segunda ejecución no duplica ninguna variable | P0 | v0.1 |
| CLI-05 | Generar `docker-compose.zero-trust.yml` aparte | `docker compose -f docker-compose.zero-trust.yml up` levanta los servicios que existan en esa versión | P0 | v0.1 |
| CLI-06 | Idempotencia, `--dry-run`, confirmación y sin sobrescribir | La segunda ejecución no cambia nada y `--dry-run` no escribe archivos | P0 | v0.1 |
| CLI-07 | Probado sobre la demo y sobre un proyecto externo | En ambos el proyecto compila y responde en modo `observe` tras `init` | P0 | v0.1 |

### Riesgos del CLI

| Riesgo | Mitigación |
| --- | --- |
| Modificar código ajeno rompe la compilación | Árbol de código en vez de regex, `--dry-run` y fragmento impreso como alternativa |
| `AppModule` con una estructura inusual | No se modifica y se explica qué pegar y dónde |
| Escribir secretos donde no deben quedar | Confirmación y comprobación de `.gitignore` |
| El CLI atrasa la v0.1 | Se empieza cuando el SDK ya funciona en la demo |

## Pruebas y empaquetado

- **Unitarias:** vectores de prueba DPoP válidos e inválidos (cada campo alterado por separado) y cada código de razón.
- **Integración con Redis real:** concurrencia del script Lua, expiración de `jti` y comportamiento ante caídas.
- **Contra la API demo:** token robado sin clave, replay y ráfaga.
- **Paquete:** TypeScript compilado a JS con tipos `.d.ts`, `exports`, `main`, `types` y `files` definidos en `package.json`, versión inicial `0.1.0`.
- **Dependencias:** `jose` para criptografía, un cliente de Redis y `@nestjs/*` como dependencias *peer*.

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Errores en la validación de DPoP | Vectores de prueba por campo y revisión contra la especificación |
| `htu` incorrecto detrás de un proxy | Origen público configurado, nunca derivado de cabeceras sin verificar |
| Verificar firmas consume CPU | Límite previo por IP antes de validar |
| El modo `full` rompe clientes | Adopción gradual desde `observe` |
| Script Lua con claves de distintos slots | Una sola instancia de Redis, documentada |

## Preguntas abiertas

- [x] ¿Bajo qué scope de npm se publica el paquete? `@dylantovar`.
- [ ] ¿Qué cliente de Redis se usa?
- [ ] ¿Admite el SDK varios emisores de access token o solo uno?
- [ ] ¿En qué proyecto NestJS propio se hace la prueba externa?
