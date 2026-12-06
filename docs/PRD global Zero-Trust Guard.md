# PRD global: Zero-Trust Guard

Nov 26, 2026 · @Dylan

## Resumen

Zero-Trust Guard protege APIs NestJS con tres piezas: un SDK (paquete npm) que decide en cada petición, un motor de riesgo con consola que observa y ajusta, y un banco de pruebas que mide si funciona. Se instala en cualquier API NestJS y se adopta por fases. Estado: borrador de proyecto de portafolio.

### Las piezas

| Pieza | Qué es | Dónde corre | Entregable |
| --- | --- | --- | --- |
| SDK `guard-sdk` | Guard de NestJS: valida token, prueba DPoP, límites y puntaje, y rechaza o deja pasar | Dentro de la API de quien lo instala | Paquete npm |
| CLI `guard-cli` | Comando `init` que instala y configura el SDK en un proyecto NestJS | En la máquina del desarrollador, una vez | Paquete npm |
| Motor de riesgo | Servicio sin interfaz: recibe eventos, calcula el puntaje, bloquea y audita | Contenedor aparte | Imagen Docker |
| Consola | Interfaz web mínima para ver incidentes, desbloquear y ajustar políticas | Contenedor aparte, sobre la API interna del motor | Imagen Docker |
| `purple-bench` | Simulador de usuarios y ataques, solo contra la API demo propia | Local o CI | Paquete del repositorio |
| API demo | API de ejemplo para proteger y probar | Local o AWS | App del repositorio |
| Redis y PostgreSQL | Estado rápido; historial y auditoría | Contenedores o servicios gestionados | Compose y Terraform |

Producto real: SDK, motor y consola. Evidencia: `purple-bench` y la API demo.

### Qué es y qué no es

- Es un guard **dentro** de la API, no un proxy ni un firewall delante de ella. La petición ya llegó al servidor; el SDK evita que llegue a la lógica de negocio.
- No frena DDoS ni sustituye un WAF.
- El SDK **lee** el puntaje de Redis; quien lo calcula es el motor, en segundo plano.
- El puntaje es un filtro más, no el único: antes cuentan token, prueba DPoP, replay, bloqueos y límites.
- No sustituye la autorización de la API: cada controlador verifica la propiedad del recurso.

## Problema

- Un access token Bearer robado puede usarse desde cualquier cliente.
- Una firma válida no detecta abuso como la enumeración de recursos o las ráfagas.
- Sin pruebas repetibles no se sabe cuánto detecta una defensa ni a quién bloquea por error.

## Objetivos

1. Rechazar tokens sin prueba de posesión y pruebas reutilizadas.
2. Contener abuso mediante rate limit en línea y puntaje de riesgo.
3. Integrarse en una API NestJS con configuración y decoradores.
4. Medir detección, falsos positivos y latencia en un entorno de prueba.
5. Mostrar capacidad en seguridad, backend e infraestructura.

## Usuarios

| Usuario | Necesidad |
| --- | --- |
| Desarrollador NestJS | Proteger rutas sin reescribir la lógica de seguridad |
| Operador de la API | Entender por qué se bloqueó una sesión |
| Evaluador del portafolio | Levantar la demo y verificar los resultados |

## Alcance

- SDK `guard-sdk` publicado como paquete npm, con tres modos de adopción: `observe`, `rate-limit` y `full`.
- CLI `guard-cli`: un comando `init` que instala y configura el SDK en un proyecto NestJS.
- Módulo opcional de emisión de tokens ligados a DPoP y librería cliente pequeña.
- Motor de riesgo con API interna, auditoría y alertas por webhook.
- Consola web mínima: incidentes, bloqueos activos, desbloqueo, lista de permitidos y políticas.
- Banco `purple-bench`, solo contra la demo propia.
- API demo con login y rutas de distinta criticidad.
- Entorno local con Docker Compose y despliegue en AWS con Terraform.

## Fuera de alcance

- Adaptador propio para Fastify y servicios en Go: el SDK apunta a NestJS sobre Express.
- Redis Cluster y alta disponibilidad del motor.
- Multi-tenant, roles complejos, gráficas elaboradas y modelos de machine learning.
- Servicio alojado (SaaS): el motor se auto-aloja.
- Sustituir un WAF, la protección DDoS o la autorización de la API.

## Arquitectura

&#91;embedded content: arquitectura · camino de la petición\]

El SDK lee y escribe en Redis y envía eventos NDJSON al motor. El motor escribe puntajes y bloqueos en Redis, y guarda incidentes y auditoría en PostgreSQL. La consola consulta y ordena acciones al motor por su API interna; \`purple-bench\` actúa como cliente de la API demo.

## Flujo de una petición

1. Límite previo por IP en proxy o memoria.
2. Validar access token: firma, emisor, audiencia y vencimiento.
3. Validar prueba DPoP: tipo, algoritmo permitido, firma y coincidencia con `cnf.jkt`.
4. Validar `htm`, `htu`, `iat` y `ath`.
5. Ejecutar un script Lua atómico: bloqueos, `jti`, rate limit, puntaje y heartbeat.
6. Comparar el puntaje con el mínimo de la ruta.
7. Ejecutar el controlador, que verifica la propiedad del recurso.
8. Emitir el evento, tanto si se acepta como si se rechaza.

## Integración en una API NestJS

Integrar el producto son dos pasos: instalar el paquete en la API y levantar los servicios que necesita.

### 1. Instalar y registrar el paquete

```bash
npm install @dylantovar/zero-trust-guard
```

```ts
ZeroTrustModule.forRoot({
  mode: 'observe',                  // observe | rate-limit | full
  redis: { url: process.env.REDIS_URL },
  riskEngine: { url: process.env.ENGINE_URL, apiKey: process.env.ENGINE_KEY },
  publicOrigin: 'https://api.miapp.com',
  sessionId: (req) => req.user?.sid,
  onEngineDown: 'fail-closed-sensitive',
})
```

Las rutas se protegen con `@UseGuards(ZeroTrustGuard)` y `@MinTrustScore(70)`. También puede ser un guard global que marque solo las rutas públicas. Los nombres de opciones son una propuesta y se fijan en v0.1.

**Instalación automática.** En lugar de estos pasos a mano, `npx @dylantovar/zero-trust-guard-cli init` instala el paquete, registra el módulo en `observe`, añade las variables de entorno y genera un `docker-compose` aparte. Se describe en el PRD 1.

### 2. Levantar los servicios

Un `docker compose` incluido en el repositorio arranca Redis, PostgreSQL, el motor y la consola. La API se conecta por variables de entorno (`REDIS_URL`, `ENGINE_URL`, `ENGINE_KEY`). Una instancia de Redis existente puede reutilizarse con un prefijo propio de claves.

### 3. Modos de adopción

| Modo | Qué hace | Qué rechaza | Riesgo de adoptarlo |
| --- | --- | --- | --- |
| `observe` | Emite eventos; el motor puntúa, pero nada se aplica | Nada | Ninguno |
| `rate-limit` | Añade límites de peticiones y bloqueos | Exceso de peticiones y sesiones o IP bloqueadas | Bajo |
| `full` | Exige token ligado a DPoP, anti-replay y puntaje por ruta | Todo lo anterior más tokens y pruebas inválidos | Alto: los clientes deben cambiar |

El modo `full` exige que el login emita tokens con `cnf.jkt` y que el cliente genere claves y envíe la cabecera `DPoP`. El módulo opcional de emisión de tokens y la librería cliente reducen ese trabajo.

### 4. Compatibilidad con cualquier API NestJS

- Funciona en `observe` y `rate-limit` sin cambiar el login ni los clientes.
- `full` requiere tokens ligados a DPoP: los emite el módulo del SDK o la propia API.
- Hay que configurar de dónde sale el `sid`, qué rutas son sensibles y el origen público para validar `htu`; detrás de un proxy, el origen real.
- Requiere Redis y el motor accesibles desde la API.
- Soportado: NestJS sobre Express. Fastify queda fuera de la v1.
- El README incluye una prueba de integración en un proyecto NestJS externo a la demo.

## PRDs por componente

Cada componente tiene su propio PRD, con interfaz, datos y criterios de aceptación. Para armar el repositorio y saber por dónde empezar, ver Doc (el PRD 0).

| PRD | Componente | Versión |
| --- | --- | --- |
| Doc | SDK `guard-sdk` | v0.1, con el CLI de instalación (y TEL-01 y RSK-04 en v0.2) |
| Doc | API demo | v0.1 |
| Doc | Motor de riesgo y auditoría | v0.2 |
| Doc | Consola y API interna del motor | v0.3 |
| Doc | `purple-bench` | v0.4 |
| Doc | Infraestructura y CI/CD | v0.5 |

## Requisitos funcionales

Prioridad: P0 = indispensable para su versión; P1 = deseable.

| ID | Componente | Requisito | Prioridad | Versión |
| --- | --- | --- | --- | --- |
| SDK-01 | SDK | Exponer `ZeroTrustModule`, `ZeroTrustGuard`, `@MinTrustScore()` y configuración tipada | P0 | v0.1 |
| SDK-02 | SDK | Validar access token y `cnf.jkt` | P0 | v0.1 |
| SDK-03 | SDK | Validar prueba DPoP: firma ES256, `typ`, `htm`, `htu`, `iat`, `ath` | P0 | v0.1 |
| SDK-04 | SDK | Rechazar `jti` repetido solo después de validar la prueba | P0 | v0.1 |
| SDK-05 | SDK | Bloqueos y rate limit atómicos con Lua | P0 | v0.1 |
| SDK-06 | SDK | Modos `observe`, `rate-limit` y `full`; `observe` nunca rechaza | P0 | v0.1 |
| SDK-07 | SDK | Configurar extractor de `sid`, rutas sensibles, origen público y política ante caídas | P0 | v0.1 |
| SDK-08 | SDK | Funcionar en NestJS sobre Express, verificado en un proyecto externo a la demo | P0 | v0.1 |
| CLI-01 | CLI | Detectar NestJS sobre Express y el gestor de paquetes; abortar sin cambios si no aplica | P0 | v0.1 |
| CLI-02 | CLI | Instalar el SDK con el gestor detectado | P0 | v0.1 |
| CLI-03 | CLI | Registrar el módulo en AppModule por árbol de código, en modo observe; si no es seguro, imprimir el fragmento | P0 | v0.1 |
| CLI-04 | CLI | Añadir variables a .env.example y generar ENGINE\_KEY en .env con confirmación | P0 | v0.1 |
| CLI-05 | CLI | Generar docker-compose.zero-trust.yml aparte (Redis en v0.1; motor y PostgreSQL desde v0.2; consola desde v0.3) | P0 | v0.1 |
| CLI-06 | CLI | Idempotente, con --dry-run y confirmación; nunca sobrescribe archivos existentes | P0 | v0.1 |
| CLI-07 | CLI | Probado sobre la demo y sobre un proyecto NestJS externo | P0 | v0.1 |
| TOK-01 | SDK | Módulo opcional de emisión de tokens ligados a DPoP y librería cliente pequeña | P1 | v0.1 |
| API-01 | Demo | Login que exige DPoP y emite token corto con `sub`, `sid`, `exp`, `cnf.jkt` | P0 | v0.1 |
| API-02 | Demo | Rutas públicas, de recursos propios y sensibles, con control de propiedad | P0 | v0.1 |
| API-03 | Demo | Refresh token rotado y ligado a la misma clave | P1 | v0.1 |
| API-04 | Demo | Semilla reproducible de usuarios, pedidos y cuentas | P0 | v0.1 |
| API-05 | Demo | Usar el SDK instalado como paquete, no como código copiado | P0 | v0.1 |
| TEL-01 | SDK | Enviar eventos NDJSON autenticados, con búfer acotado y contador de pérdidas | P0 | v0.2 |
| RSK-01 | Motor | Validar esquema y descartar eventos duplicados por ID | P0 | v0.2 |
| RSK-02 | Motor | Reglas de replay, enumeración, fallos repetidos y cambio de red | P0 | v0.2 |
| RSK-03 | Motor | Escribir puntaje 0–100, recuperarlo gradualmente y publicar heartbeat | P0 | v0.2 |
| RSK-04 | SDK | Comparar puntaje con el mínimo de la ruta | P0 | v0.2 |
| RSK-05 | Motor | Bloquear y revocar sesiones críticas; una revocada no se recupera | P0 | v0.2 |
| AUD-01 | Motor | Auditoría ordenada con `prev_hash` y anclaje externo del último hash | P0 | v0.2 |
| AUD-02 | Motor | Alerta por webhook con las reglas que la causaron | P1 | v0.2 |
| ENG-01 | Motor | API interna autenticada: listar incidentes y bloqueos, desbloquear, bloquear, editar política y verificar auditoría | P0 | v0.3 |
| CON-01 | Consola | Lista de incidentes: sesión, puntaje, reglas que restaron puntos y acción tomada | P0 | v0.3 |
| CON-02 | Consola | Bloqueos activos con botón para desbloquear una sesión o IP | P0 | v0.3 |
| CON-03 | Consola | Bloqueo manual y lista de permitidos | P1 | v0.3 |
| CON-04 | Consola | Edición de umbrales y pesos versionados | P1 | v0.3 |
| CON-05 | Consola | Botón que verifica la cadena de hashes de auditoría | P1 | v0.3 |
| CON-06 | Consola | Autenticación propia, red privada y cada acción registrada en la auditoría | P0 | v0.3 |
| PT-01 | purple-bench | Tráfico legítimo y ataques: token sin clave, replay, firma alterada, ráfagas, enumeración | P0 | v0.4 |
| PT-02 | purple-bench | Reporte JSON y Markdown con métricas y configuración usada | P0 | v0.4 |
| PT-03 | purple-bench | Lista de destinos permitidos: apuntar a otro host aborta la corrida | P0 | v0.4 |
| PT-04 | purple-bench | Escenarios de ajuste y reservados, reportados por separado | P0 | v0.4 |
| INF-01 | Infra | AWS con Terraform: ALB, ECS Fargate, RDS, ElastiCache sin modo cluster, ECR, Secrets Manager, CloudWatch | P0 | v0.5 |
| INF-02 | CI/CD | GitHub Actions con OIDC, pruebas y escaneo de dependencias, imágenes e IaC | P0 | v0.5 |
| INF-03 | Infra | Docker Compose local con todos los servicios | P0 | v0.5 |
| INF-04 | Infra | Presupuesto con alertas antes del primer `terraform apply` | P0 | v0.5 |

## Requisitos no funcionales

- **Seguridad:** usar `jose` para criptografía; permitir solo algoritmos declarados; nunca registrar tokens ni contraseñas.
- **Origen:** construir `htu` desde el origen público configurado, sin query ni fragmento.
- **Rendimiento:** la telemetría no bloquea la respuesta HTTP.
- **Observabilidad:** cada rechazo tiene un código de razón.
- **Operación:** el entorno local arranca con `docker compose up`.
- **Costo:** alertas de presupuesto en AWS y destrucción del entorno tras la demo.

## Datos

| Dónde | Clave o tabla | Función |
| --- | --- | --- |
| Redis | `block:ip:{ip}`, `block:sid:{sid}` | Bloqueo temporal |
| Redis | `jti:{jkt}:{jti}` | Anti-replay, TTL propuesto de 150 s |
| Redis | `rate:sid:{sid}` | Contador por ventana |
| Redis | `score:sid:{sid}` | Puntaje, TTL renovado mientras viva la sesión |
| Redis | `engine:heartbeat` | Señal de vida del motor, TTL corto |
| PostgreSQL | `policies` | Reglas, pesos y umbrales versionados |
| PostgreSQL | `sessions` | Estado y revocación |
| PostgreSQL | `incidents` | Señales, puntaje y acción |
| PostgreSQL | `audit_log` | Registros encadenados por hash |

La tolerancia de `iat` propuesta es ±60 s. El TTL de `jti` debe cubrir toda esa ventana.

## Respuestas y fallos

| Situación | Resultado |
| --- | --- |
| Token, prueba o replay inválidos | 401 |
| Bloqueo o puntaje insuficiente | 403 |
| Exceso de peticiones | 429 |
| Motor sin heartbeat, ruta sensible | 503 |
| Motor sin heartbeat, ruta de bajo riesgo | Permitir con validación y límites |
| Redis caído, ruta sensible | 503 |
| Redis caído, ruta pública | Permitir y registrar (*fail-open*) |
| Redis caído, ruta autenticada de bajo riesgo | 503 propuesto, porque no se puede comprobar replay ni bloqueo |

Un puntaje ausente equivale a 100 solo si el motor está vivo.

## Métricas de éxito

Son metas propuestas, no resultados. Se ajustan tras la primera medición.

| Métrica | Meta en entorno de prueba |
| --- | --- |
| Replay y token sin clave rechazados | 100 % de los casos definidos |
| Ráfagas y enumeración detectadas | ≥ 90 % en escenarios reservados |
| Usuarios legítimos bloqueados | < 1 % |
| Latencia añadida por el SDK, p95 | < 15 ms en local |
| Tiempo desde la señal hasta el bloqueo, p95 | < 2 s |

## Fases y criterios de aceptación

| Versión | Entrega | Se acepta cuando |
| --- | --- | --- |
| v0.1 | SDK, modos de adopción, CLI de instalación, Redis, API demo | Pruebas de token robado, replay y rate limit pasan; el paquete se instala en la demo y, con `init`, en un proyecto NestJS externo en modo `observe` |
| v0.2 | Motor, puntaje, auditoría | Una enumeración baja el puntaje y bloquea; alterar un registro rompe la verificación |
| v0.3 | API interna y consola | Un operador ve un incidente, desbloquea la sesión y la acción queda auditada |
| v0.4 | purple-bench | Un comando genera el reporte con las cinco métricas |
| v0.5 | Terraform, CI/CD, observabilidad | El entorno se crea y destruye desde código; el pipeline pasa |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| Alcance excesivo para una sola persona | Cerrar y publicar cada versión antes de la siguiente; la consola es mínima |
| Métricas infladas por ataques propios | Reservar escenarios que no se usen para ajustar reglas |
| XSS o dispositivo comprometido firma pruebas válidas | Documentarlo en el modelo de amenazas |
| Inundación oculta eventos | Autenticar la ingesta y medir pérdidas |
| La consola puede desbloquear sesiones y es un objetivo | Autenticación propia, red privada y auditoría de cada acción |
| El modo `full` rompe clientes existentes | Adopción gradual con `observe` y `rate-limit` |
| Lua con claves de distintos slots | Una sola instancia de Redis, documentada |
| Costos de AWS | Presupuesto con alertas y entorno efímero |

## Preguntas abiertas

- [ ] ¿Cuántas horas semanales habrá y cuál es la fecha objetivo de v0.1?
- [x] ¿Bajo qué scope de npm se publicará el paquete? `@dylantovar`.
- [ ] ¿Dónde se anclará el último hash de auditoría?
- [ ] ¿En qué proyecto NestJS propio se hará la prueba de integración externa?
- [ ] ¿La consola será una app Next.js o una página sencilla sobre la API interna?
