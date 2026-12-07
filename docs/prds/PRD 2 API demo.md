# PRD 2: API demo

Dec 5, 2026 · @Dylan

La API demo es la aplicación NestJS que el SDK protege y contra la que corre el banco de pruebas (v0.1). Deriva de Doc.

## Propósito y alcance

Sin una API que proteger no hay nada que probar. La demo da al SDK un login con tokens ligados a DPoP, rutas de distinta criticidad y recursos con dueño, y es el blanco de `purple-bench`.

**Incluye**

- Login y refresh con prueba DPoP.
- Rutas públicas, de recursos propios y sensibles.
- Control de propiedad en cada recurso.
- Usuarios y datos semilla reproducibles.
- El SDK instalado como paquete, igual que lo haría un tercero.

**No incluye**

- Lógica de negocio real, frontend ni multi-tenant.
- Almacenar datos reales: todo es sintético.

## Endpoints y criticidad

Los puntajes mínimos son valores propuestos y se ajustan con las mediciones.

| Endpoint | Criticidad | Reglas |
| --- | --- | --- |
| `POST /auth/login` | Pública | Exige prueba DPoP; emite access y refresh token |
| `POST /auth/refresh` | Pública con refresh token | Rota el refresh token y lo liga a la misma clave |
| `GET /health` | Pública | `@Public()`, sin puntaje |
| `GET /products` | Baja | Token con DPoP, `@MinTrustScore(30)` |
| `GET /orders/:id` | Media | Token con DPoP, `@MinTrustScore(50)`, solo el dueño del pedido |
| `POST /transfers` | Sensible | Token con DPoP, `@MinTrustScore(70)`, solo desde cuentas propias |

Los identificadores de `/orders/:id` son secuenciales a propósito, para que el banco de pruebas pueda simular enumeración.

## Tokens y login con DPoP

Con un token Bearer normal, quien lo roba puede usarlo. Con DPoP el token queda atado a la clave de quien hizo login.

1. El cliente genera un par de claves ES256; la privada nunca sale de él y en navegador es no exportable.
2. Envía `POST /auth/login` con credenciales y la cabecera `DPoP`: una prueba firmada con su clave pública, `htm`, `htu`, `iat` y `jti`.
3. La API valida la prueba y las credenciales.
4. Emite un access token corto con la huella de la clave (`cnf.jkt`) y un refresh token ligado a la misma clave.

| Claim del access token | Contenido |
| --- | --- |
| `sub` | Identificador del usuario |
| `sid` | Identificador de la sesión, el que usa el motor |
| `iss`, `aud` | Emisor y audiencia que el SDK verifica |
| `exp` | Vencimiento corto (propuesta: 5 minutos) |
| `cnf.jkt` | Huella de la clave pública del cliente |

Cada refresh invalida el refresh token anterior. Reutilizar uno ya rotado revoca la sesión (propuesta). Para firmar y verificar se usa `jose`, sin criptografía propia.

## Usuarios semilla y datos

Un script de semilla con valor fijo crea siempre los mismos datos, para que las corridas de `purple-bench` sean repetibles. Todo es sintético. Los datos viven en PostgreSQL, en un esquema aparte del del motor (propuesta).

| Entidad | Contenido |
| --- | --- |
| Usuarios | 30 usuarios legítimos y 1 cuenta que el atacante simulado usa con credenciales válidas |
| Pedidos | Varios por usuario, con identificadores secuenciales globales |
| Cuentas | Una por usuario, con saldo ficticio |

La cuenta del atacante es válida a propósito: la enumeración de recursos ajenos es el caso que el control de propiedad y el motor deben detectar.

## Requisitos y criterios de aceptación

| ID | Requisito | Se acepta cuando | Prioridad |
| --- | --- | --- | --- |
| API-01 | Login que exige DPoP y emite token corto con `sub`, `sid`, `exp`, `cnf.jkt` | Un login sin prueba DPoP falla; con prueba válida el token lleva la huella de la clave | P0 |
| API-02 | Rutas públicas, de recursos propios y sensibles, con control de propiedad | Un usuario no puede leer el pedido de otro ni transferir desde otra cuenta | P0 |
| API-03 | Refresh token rotado y ligado a la misma clave | El refresh anterior deja de servir; usarlo desde otra clave falla | P1 |
| API-04 | Semilla reproducible de usuarios, pedidos y cuentas | Dos ejecuciones producen los mismos datos | P0 |
| API-05 | El SDK instalado como paquete, no como código copiado | La demo importa `guard-sdk` igual que cualquier tercero | P0 |

## Riesgos

| Riesgo | Mitigación |
| --- | --- |
| La demo es tan simple que no demuestra nada | Rutas de tres criticidades, dueños de recursos y una cuenta de atacante válida |
| El control de propiedad falla y se confunde con un fallo del SDK | Pruebas propias de la demo, separadas de las del SDK |
| Resultados que dependen de una demo hecha a la medida | Prueba externa del SDK en otro proyecto NestJS, en `observe` |

## Preguntas abiertas

- [ ] ¿Los datos viven en PostgreSQL o en memoria?
- [ ] ¿Cuánto dura el access token en la demo?
- [ ] ¿La librería cliente de DPoP es parte del SDK o de la demo?
