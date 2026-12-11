---
title: Claves de Redis
description: Las claves que comparten el guard y el motor.
sidebar:
  order: 5
---

Todas las claves empiezan con tu `keyPrefix`. Este es el contrato entre el motor, que escribe, y el guard, que lee.

| Clave | La escribe | Significado |
| --- | --- | --- |
| `block:ip:{ip}` | Motor | Esta dirección está bloqueada |
| `block:sid:{sid}` | Motor | Esta sesión está bloqueada |
| `score:sid:{sid}` | Motor | El puntaje de confianza de la sesión |
| `restrict:sub:{sub}` | Motor | Puntaje máximo que pueden tener las sesiones de este usuario |
| `engine:heartbeat` | Motor | El motor está vivo |
| `rate:sid:{sid}`, `rate:ip:{ip}` | Guard | Contadores del límite de tasa |
| `jti:{jkt}:{jti}` | Guard | Una prueba ya usada |
| `events` | Guard | Stream de eventos, cuando está activado |

Las demás claves `engine:*` son estado interno del motor.
