---
title: Qué hacer y qué no
description: Prácticas que mantienen eficaz al guard, y errores que lo desactivan en silencio.
sidebar:
  order: 1
---

La mayoría de estos errores fallan **en silencio**: la API sigue funcionando y la protección ya no está.

## Identidad

| Haz | No hagas | Qué sale mal |
| --- | --- | --- |
| Tomar el id de sesión del token verificado | Leerlo de un header, cookie o body | Un atacante lo rota y escapa de todos los bloqueos |
| Comprobar la propiedad en cada controlador | Asumir que un token válido implica permiso | Cualquiera con sesión lee los datos de cualquiera |
| Usar access tokens de vida corta | Emitir tokens que duran días | Una clave y un token robados siguen sirviendo |

## Red

| Haz | No hagas | Qué sale mal |
| --- | --- | --- |
| Confiar solo en tu propio proxy | Confiar en cualquier `X-Forwarded-For` | Los clientes eligen su IP y esquivan los límites |
| Definir `publicOrigin` de forma explícita | Esperar que se deduzca de `Host` | Todas las pruebas fallan detrás de un proxy |
| Mantener privados el motor y la consola | Publicar sus puertos | Alguien puede intentar levantar bloqueos |

## Despliegue

| Haz | No hagas | Qué sale mal |
| --- | --- | --- |
| Empezar en `observe` y leer `readiness` | Desplegar `full` directamente | Rechazas a tus propios usuarios |
| Actualizar todos los clientes antes de `full` | Olvidar scripts y llamadas entre servidores | Todos reciben 401 |
| Elegir `onEngineDown` a propósito | Dejar el valor por defecto sin tener el motor | Las rutas sensibles responden 503 |

## Clientes

| Haz | No hagas | Qué sale mal |
| --- | --- | --- |
| Firmar una prueba nueva en cada intento | Dejar que una librería HTTP reintente el mismo request | `replay`, y la sesión pierde confianza |
| Mantener la clave privada como no extraíble | Exportarla a `localStorage` | Cualquier script puede robarla |

## Secretos

| Haz | No hagas |
| --- | --- |
| Respaldar el archivo de secretos fuera de git | Subirlo al repositorio |
| Usar `ENGINE_KEY` y `CONSOLE_KEY` distintas | Reutilizar una clave para las dos |
