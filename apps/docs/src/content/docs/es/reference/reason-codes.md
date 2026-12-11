---
title: Códigos de rechazo
description: Todos los motivos por los que se puede rechazar un request.
sidebar:
  order: 2
---

Un request rechazado recibe `{ "error": "...", "reason": "..." }`.

| Motivo | Status | Significado |
| --- | --- | --- |
| `invalid_token` | 401 | Falta el access token, es inválido, expiró o no está atado a una clave |
| `invalid_dpop` | 401 | Falta la prueba o no pasa alguna comprobación |
| `dpop_mismatch` | 401 | La prueba se firmó con una clave distinta a la del token |
| `replay` | 401 | La prueba ya se usó |
| `blocked` | 403 | La sesión o la dirección está bloqueada |
| `low_score` | 403 | El puntaje está por debajo de lo que exige la ruta |
| `rate_limited` | 429 | Demasiados requests |
| `redis_unavailable` | 503 | El guard no llega a Redis |
| `engine_down` | 503 | No hay heartbeat del motor ni puntaje para esta sesión |
