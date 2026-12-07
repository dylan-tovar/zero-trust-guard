# PRD 4: Consola

Dec 5, 2026 · @Dylan

La consola es una app Next.js mínima para ver incidentes, desbloquear sesiones y ajustar políticas (v0.3). Deriva de Doc.

## Alcance y usuarios

Sin consola, el sistema bloquea y nadie puede revisar ni corregir una decisión. La consola es una app Next.js (App Router, Tailwind v4) aparte que solo habla con la API interna del motor. Tiene un único rol: el operador.

**Incluye**

- Cinco pantallas: incidentes, bloqueos activos, permitidos, políticas y auditoría.
- Acciones: desbloquear, bloquear, permitir, editar umbrales y verificar la cadena de hashes.
- Autenticación propia.

**No incluye**

- Gráficas elaboradas, multi-tenant ni roles complejos.
- Acceso directo a Redis o PostgreSQL.
- Ser un requisito para que el SDK o el motor funcionen.

## Pantallas y acciones

| Pantalla | Qué muestra | Acciones | Requisito |
| --- | --- | --- | --- |
| Incidentes | Sesión, puntaje, reglas que restaron puntos y acción tomada | Abrir el detalle | CON-01 |
| Bloqueos activos | Sesiones e IP bloqueadas, con motivo y expiración | Desbloquear una sesión o IP | CON-02 |
| Permitidos y bloqueo manual | IP de confianza e IP bloqueadas a mano | Añadir y quitar | CON-03 |
| Políticas | Umbrales y pesos de cada regla, con su versión | Editar y crear una versión nueva | CON-04 |
| Auditoría | Registros encadenados por hash | Verificar la cadena | CON-05 |

Todas las acciones piden confirmación y registran quién las hizo y por qué.

## API interna del motor

El motor expone una API interna (ENG-01, v0.3) solo en la red privada. La consola es su único cliente previsto. Las rutas son una propuesta.

| Ruta | Función |
| --- | --- |
| `GET /internal/incidents` y `/internal/incidents/:id` | Listar con filtros y abrir el detalle |
| `GET /internal/blocks` | Bloqueos activos de sesión e IP |
| `POST /internal/blocks` | Bloqueo manual |
| `DELETE /internal/blocks/:tipo/:valor` | Desbloquear una sesión o IP |
| `GET`, `POST` y `DELETE /internal/allowlist` | Lista de permitidos |
| `GET /internal/policies` y `POST /internal/policies` | Leer y publicar una versión nueva |
| `GET /internal/audit` y `POST /internal/audit/verify` | Consultar y verificar la cadena |

Cada escritura lleva la identidad del operador y un motivo, y el motor las registra en la auditoría (AUD-01). La consola se autentica ante el motor con una clave de servicio.

## Seguridad y auditoría de acciones

La consola puede desbloquear sesiones y cambiar umbrales, así que es un objetivo de ataque (CON-06).

- **Autenticación propia** con cookies de sesión `HttpOnly` y `SameSite`, y protección contra CSRF en cada acción.
- **Acceso por red privada**, sin exposición directa a Internet; la forma concreta queda en las preguntas abiertas.
- **La clave de servicio del motor vive solo en el servidor** de Next.js, nunca en el navegador.
- **Datos del atacante.** Rutas, agentes de usuario y otros campos vienen de tráfico hostil: se muestran siempre escapados y como texto.
- **Límite de intentos** en el login de la consola.
- **Cada acción queda en la auditoría** con operador, motivo, fecha y resultado, y pide confirmación antes de ejecutarse.

## Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Prioridad |
| --- | --- | --- | --- |
| ENG-01 | API interna autenticada del motor | Una llamada sin clave de servicio devuelve 401; cada escritura exige operador y motivo | P0 |
| CON-01 | Lista de incidentes con sesión, puntaje, reglas y acción | Un incidente real aparece con las reglas que restaron puntos | P0 |
| CON-02 | Bloqueos activos con botón de desbloqueo | Tras desbloquear, la siguiente petición de esa sesión no recibe 403 por bloqueo | P0 |
| CON-03 | Bloqueo manual y lista de permitidos | Una IP permitida no se bloquea; una IP bloqueada a mano sí | P1 |
| CON-04 | Edición de umbrales y pesos versionados | Editar crea una versión nueva y el motor la usa | P1 |
| CON-05 | Verificación de la cadena de hashes | Con un registro alterado a mano, la verificación falla y lo indica | P1 |
| CON-06 | Autenticación propia, red privada y auditoría de cada acción | Sin sesión no se ve nada; cada acción aparece en la auditoría con su operador | P0 |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| La consola es un objetivo: puede desbloquear sesiones | Autenticación propia, red privada y auditoría de cada acción |
| XSS por datos del atacante mostrados en pantalla | Todo campo externo se muestra escapado y como texto |
| Desbloqueo por error | Confirmación y registro del motivo |
| La consola crece más allá de lo mínimo | Cinco pantallas; el resto queda fuera de alcance |

## Preguntas abiertas

- [ ] ¿Cómo se llega a la consola: VPN, túnel o lista de IP permitidas?
- [ ] ¿La autenticación es propia (usuario y contraseña) o un proveedor externo?
- [ ] ¿Hace falta más de un operador en la primera versión?
