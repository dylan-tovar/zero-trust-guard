---
title: ¿Qué es Zero-Trust Guard?
description: El problema que resuelve, qué comprueba y qué no cubre.
sidebar:
  order: 1
---

Con un token `Bearer` normal, quien tenga el token puede usarlo. Zero-Trust Guard comprueba cada request a tu API de NestJS, para que tener el token ya no sea suficiente.

## Qué comprueba

| Comprobación | Pregunta que responde |
| --- | --- |
| Access token y prueba DPoP | ¿Quien envía tiene la clave privada a la que está atado el token? |
| Anti-replay | ¿Ya se usó exactamente esta prueba? |
| Límites de tasa | ¿Esta sesión o dirección está enviando demasiado? |
| Bloqueos | ¿Ya se rechazó a esta sesión o dirección? |
| Puntaje de confianza | ¿Esta sesión es lo bastante confiable para esta ruta? |

## Adóptalo por pasos

| Modo | Qué rechaza | ¿Cambian tus clientes? |
| --- | --- | --- |
| `observe` | Nada. Registra lo que rechazaría | No |
| `rate-limit` | Exceso de tráfico, llamadas bloqueadas y rutas no públicas mientras Redis está caído | No |
| `full` | Todo lo anterior, más tokens sin atar, replays y puntajes bajos | Sí |

## Qué no cubre

| No cubierto | Por qué |
| --- | --- |
| XSS o un dispositivo comprometido | El atacante puede firmar pruebas válidas con la clave de la víctima |
| Autorización | Cada controlador sigue teniendo que comprobar quién es dueño del recurso |
| GraphQL y WebSockets | El guard los deja pasar sin comprobar |
| DDoS, ni reemplaza a un WAF | El request ya llegó a tu servidor |
| Redis Cluster | Solo una instancia de Redis |

:::caution
Es un proyecto en etapa temprana (0.x), mantenido por una sola persona, y no tuvo una auditoría de seguridad externa.
:::
