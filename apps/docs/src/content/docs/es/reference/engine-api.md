---
title: API del motor
description: Los endpoints HTTP del motor de riesgo.
sidebar:
  order: 6
---

Dos APIs con **dos claves distintas**. La clave del SDK vive dentro de tu aplicación, así que si se filtra no debe permitir levantar bloqueos.

## Para el SDK (`ENGINE_KEY`)

| Endpoint | |
| --- | --- |
| `POST /v1/events` | Lote de eventos en NDJSON |
| `GET /v1/stats` | Contadores |
| `GET /health` | No necesita clave |

## Para la consola (`CONSOLE_KEY`)

| Endpoint | |
| --- | --- |
| `GET /internal/incidents` | Incidentes y las reglas que se activaron |
| `GET`, `POST /internal/blocks` | Listar o crear bloqueos |
| `DELETE /internal/blocks/:kind/:value` | Levantar un bloqueo o una restricción |
| `GET`, `POST`, `DELETE /internal/allowlist` | Direcciones de confianza |
| `GET`, `POST /internal/policies` | Versiones de la política de puntaje |
| `GET /internal/audit`, `POST /internal/audit/verify` | Leer y verificar el registro de auditoría |

Toda escritura necesita un `operator` y un `reason`, y queda auditada. Mantén esta API fuera de Internet.

Detalle de requests y respuestas: [README del motor](https://github.com/dylan-tovar/zero-trust-guard/blob/main/apps/risk-engine/README.md) (en inglés).
