---
title: Cobertura OWASP
description: Qué previene el guard, qué solo detecta y qué no cubre de A01 Control de acceso roto y A07 Fallos de autenticación del OWASP Top 10 2025.
sidebar:
  order: 8
---

El guard responde a dos categorías del [OWASP Top 10 2025](https://owasp.org/Top10/): **A01 Control de acceso roto** y **A07 Fallos de autenticación**. No es una herramienta de auditoría y no cubre ninguna de las dos por completo. Esta página dice con exactitud dónde ayuda y dónde se detiene.

Tres palabras se usan a propósito:

- **Previene**: la petición mala nunca llega a su código.
- **Detecta**: el guard necesita ver algunas peticiones malas primero, y entonces baja el puntaje, bloquea o registra. Un atacante paciente puede quedar por debajo de los umbrales.
- **No cubierto**: el guard no lo ve. Debe resolverlo su aplicación.

## A01 Control de acceso roto

El guard **no** hace autorización: cada controlador debe seguir comprobando de quién es el recurso. Lo que sí puede hacer es notar a quien busca lo que no debería alcanzar.

| Qué hace el atacante | Qué hace el guard | Regla |
| --- | --- | --- |
| Pide muchos identificadores y se los rechazan (403 o 404) | **Detecta.** La sesión pierde confianza y se bloquea. Una query string cuenta como un recurso distinto | [`enumeration`](/zero-trust-guard/es/concepts/trust-score/) |
| Reparte esa búsqueda en varias sesiones de un mismo usuario | **Detecta** | `accountEnumeration` |
| Pide varias cosas protegidas (administración, transferencias) y la aplicación las rechaza | **Detecta.** Solo cuenta los 403 que devuelve su aplicación, en rutas marcadas con `@MinTrustScore` | `privilegeProbing` |
| Lee muchos recursos distintos de una misma plantilla de ruta y recibe respuesta | **Detecta, pero por defecto solo observa**: registra el incidente y no quita puntos hasta que se los asigne | `resourceWalk` |

**No cubierto en A01**

- **Una sola petición que devuelve datos ajenos con un 200.** El guard no sabe de quién es cada recurso, así que una referencia directa insegura a un objeto no deja rastro. `resourceWalk` solo ve un recorrido de muchos.
- Un recorrido más lento que los umbrales, o repartido entre **usuarios distintos**: las reglas cuentan por sesión y por usuario, nunca entre usuarios.
- Identificadores consecutivos: `resourceWalk` cuenta recursos distintos, no si van en secuencia. Tiene un solo umbral para todas las rutas.
- Comprobaciones de autorización ausentes, escalada de privilegios cambiando un rol, mala configuración de CORS y navegación forzada a páginas sin enlace que responden 200.
- Cualquier transporte que no sea HTTP.

## A07 Fallos de autenticación

| Qué hace el atacante | Qué hace el guard | Requiere |
| --- | --- | --- |
| Usa un **token de acceso robado** desde otra máquina | **Previene.** El token está atado a una clave que el ladrón no tiene ([DPoP](/zero-trust-guard/es/concepts/dpop/)) | Modo `full` |
| Reenvía una **petición capturada** | **Previene.** Cada prueba se acepta una sola vez ([replay](/zero-trust-guard/es/concepts/replay/)) | Modo `full` |
| Usa una sesión desde otra IP o user agent | **Detecta.** Quita unos pocos puntos | `networkChange` |
| **Password spraying**: una dirección prueba muchas cuentas distintas | **Detecta y bloquea la dirección** durante una hora | `@LoginRoute()` en la ruta de inicio de sesión |
| **Credential stuffing**: muchas direcciones fallan sobre una cuenta | **Registra** el hecho en el log de auditoría y **nunca bloquea** la cuenta, o un atacante podría dejar fuera a su dueño | `@LoginRoute()` en la ruta de inicio de sesión |

Las reglas de inicio de sesión cuentan cuentas y direcciones distintas, y el SDK envía solo un hash corto de la cuenta, nunca la cuenta. Están activas por defecto en una base nueva y **desactivadas** en una política guardada antes de que existieran. Vea [puntaje de confianza](/zero-trust-guard/es/concepts/trust-score/).

**No cubierto en A07**

- Contraseñas débiles o filtradas, reglas de contraseña y autenticación multifactor. Corresponden a su proveedor de identidad o a su código de inicio de sesión.
- Un ataque **lento o distribuido**, con pocos intentos por dirección y por cuenta, queda por debajo de los umbrales.
- El credential stuffing **solo se reporta**. Nada detiene los intentos: esa regla no bloquea la dirección.
- Fijación de sesión, recuperación insegura de contraseña y tokens que nunca vencen.
- Tokens bearer en modo `observe` o `rate-limit`: sin el modo `full` no hay prueba de posesión.

## En la consola

Los incidentes y los bloqueos llevan una etiqueta con su categoría, para que pueda ordenar la revisión por lo que significan:

| Regla | Etiqueta |
| --- | --- |
| `enumeration`, `accountEnumeration`, `resourceWalk`, `privilegeProbing` | A01 Control de acceso roto |
| `replay`, `networkChange` y el bloqueo por password spraying | A07 Fallos de autenticación |
| `repeatedFailures`, `rateAbuse` | Sin etiqueta. Una racha de errores o una inundación no es por sí sola un fallo de control de acceso ni de autenticación |

Una dirección bloqueada por password spraying lleva su etiqueta en la página Bloqueos. El incidente de ese bloqueo no se etiqueta en la lista de incidentes.

La etiqueta dice de qué trata una regla, no que su aplicación sea vulnerable. Léala junto con el [modelo de amenazas](/zero-trust-guard/es/concepts/threat-model/).
