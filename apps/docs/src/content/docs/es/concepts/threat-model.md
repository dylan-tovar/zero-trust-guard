---
title: Modelo de amenazas
description: Qué ataques detiene el guard, cuáles solo detecta y cuáles no cubre.
sidebar:
  order: 1
---

Una herramienta de seguridad solo sirve si sabes hasta dónde llega. Lee esto antes de depender de ella.

## La pregunta de fondo

Una API normal pregunta "¿es válido este token?". Zero trust pregunta, en **cada request**, "¿quien lo envía sigue siendo alguien en quien deba confiar para hacer *esto*?". Un token válido es un dato más, no la respuesta.

## Qué cubre

Para las dos categorías del OWASP Top 10 a las que responde, A01 y A07, vea [Cobertura OWASP](/zero-trust-guard/es/concepts/owasp-coverage/).

| Ataque | Defensa | Necesita |
| --- | --- | --- |
| Un access token robado y usado desde otra máquina | El token está atado a una clave que el ladrón no tiene ([DPoP](/zero-trust-guard/es/concepts/dpop/)) | Modo `full` |
| Un request capturado y enviado de nuevo | Cada prueba se acepta una sola vez ([replay](/zero-trust-guard/es/concepts/replay/)) | Modo `full` |
| Avalanchas de requests desde una sesión o dirección | [Límites de tasa](/zero-trust-guard/es/concepts/rate-limits-and-blocks/) | `rate-limit` o `full` |
| Recorrer identificadores para encontrar datos de otros | La sesión [pierde confianza](/zero-trust-guard/es/concepts/trust-score/) y se bloquea | Modo `full` y el motor de riesgo |
| Alguien que edita el registro de lo que se bloqueó | Una [cadena de hashes](/zero-trust-guard/es/concepts/audit-chain/) deja el cambio a la vista | El motor de riesgo |

## Qué no cubre

| No cubierto | Por qué |
| --- | --- |
| XSS o un dispositivo comprometido | El atacante puede firmar pruebas válidas con la clave de la víctima |
| Autorización | Cada controlador sigue teniendo que comprobar quién es dueño del recurso |
| GraphQL, WebSockets y otros transportes que no son HTTP | El guard los deja pasar sin comprobar |
| Una búsqueda repartida entre muchas cuentas | Las reglas cuentan por sesión y por usuario, nunca entre usuarios. [Medido](/zero-trust-guard/es/results/benchmark/#repartido-entre-sesiones-y-cuentas) |
| Denegación de servicio por volumen | El request ya llegó a tu servidor. Usa un CDN o un WAF |
| Un servidor modificado o ya comprometido | El guard se ejecuta dentro de él |

## Detectar no es prevenir

Las firmas y el control de replay **previenen**: el request malo nunca llega a tu código. El puntaje **detecta**: necesita ver algunos requests malos antes de bloquear, así que un atacante logra pasar unos cuantos, y uno paciente puede quedarse por debajo de los umbrales. Mira las [reglas y sus límites](/zero-trust-guard/es/concepts/trust-score/).
