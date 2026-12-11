---
title: CLI
description: Comandos y flags del CLI de Zero-Trust Guard.
sidebar:
  order: 3
---

Ejecútalo con `npx @dylantovar/zero-trust-guard-cli <comando>`.

## `init`

Instala el SDK, registra el módulo y genera las variables de entorno y un archivo Compose para Redis.

| Flag | Por defecto | |
| --- | --- | --- |
| `--mode <mode>` | `observe` | Modo de adopción |
| `--dry-run` | apagado | Muestra los cambios sin escribir nada |
| `-y, --yes` | apagado | Acepta todas las confirmaciones |
| `--skip-install` | apagado | No ejecuta el gestor de paquetes |
| `--cwd <dir>` | el actual | Directorio del proyecto |

## `readiness`

Indica si es seguro pasar al siguiente modo.

| Flag | Por defecto | |
| --- | --- | --- |
| `--redis-url <url>` | `$REDIS_URL`, si no `redis://localhost:6379` | El Redis del guard |
| `--prefix <prefix>` | vacío | El `redis.keyPrefix` del guard |
| `--hours <n>` | `24` | Cuánto tiempo hacia atrás mirar |
| `--json` | apagado | Salida en JSON |

## `events`

Lista los requests recientes. Necesita `eventStream` activado.

| Flag | Por defecto | |
| --- | --- | --- |
| `--redis-url <url>`, `--prefix <prefix>` | como arriba | |
| `--since <duration>` | `1h` | `30m`, `6h`, `2d` |
| `--would-reject` | apagado | Solo lo que rechazaría un modo más estricto |
| `--reason <reason>` | todos | Un [código de rechazo](/zero-trust-guard/es/reference/reason-codes/) |
| `--route <text>` | todas | Rutas que contengan este texto |
| `--limit <n>` | `50` | Cuántos mostrar |
| `--json` | apagado | Salida en JSON |

## `deploy`

Escribe un archivo Compose de producción y los secretos para el motor y la consola. Ejecútalo de nuevo para actualizar.

| Flag | |
| --- | --- |
| `--redis-url <url>` | Usa el Redis de tu app |
| `--dry-run` | Muestra los cambios sin escribir nada |
| `--cwd <dir>` | Dónde escribir los archivos |

## `demo`

Levanta toda la demo desde imágenes ya construidas. `--no-open` evita abrir el navegador. `demo down` la detiene, y `demo down --wipe` además borra sus datos.
