---
title: Decisiones de diseño
description: Las principales elecciones del proyecto y el motivo de cada una.
sidebar:
  order: 4
---

El registro completo, con fechas, está en [DECISIONS.md](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/DECISIONS.md) (en inglés). Estas son las que definen cómo se comporta el sistema.

| Decisión | Motivo |
| --- | --- |
| Los tokens se atan con DPoP, no con mTLS | No hay certificados que administrar ni cambios en el proxy. [Comparación](/zero-trust-guard/es/concepts/dpop/#por-qué-dpop-y-no-mtls) |
| El puntaje usa reglas fijas, no machine learning | No hay tráfico de producción con qué entrenar, y un bloqueo tiene que poder explicarse. [Detalle](/zero-trust-guard/es/concepts/trust-score/#por-qué-reglas-y-no-machine-learning) |
| La enumeración también se cuenta por usuario, pero se castiga por sesión | Repartir la búsqueda entre sesiones ya no la esconde, y el dueño real de la cuenta no queda afuera. [Detalle](/zero-trust-guard/es/concepts/trust-score/#enumeración-repartida-entre-sesiones) |
| Los límites usan ventanas fijas, no deslizantes | Un solo contador mantiene chico el script que corre en cada request; el límite frena abusos, no cobra consumo. [Detalle](/zero-trust-guard/es/concepts/rate-limits-and-blocks/#por-qué-una-ventana-fija) |
| `@Public()` omite las credenciales, no la protección | Un endpoint de login no necesita token, pero sí límites y bloqueos |
| Un token atado enviado como `Bearer` se rechaza | Aceptarlo permitiría saltarse la atadura |
| Redis actúa primero, PostgreSQL después | Un bloqueo se aplica sin esperar a la base de datos; una escritura fallida se reintenta |
| La cola de eventos está en memoria, no es durable | La telemetría es de mejor esfuerzo y nunca debe hacer fallar un request; ambos lados cuentan lo que pierden |
| La consola tiene su propia clave, nunca la del SDK | La app protegida es lo que más probablemente se filtre; no debe poder desbloquear a nadie |
| Sin clave de consola, la API interna rechaza a todos | Un ajuste olvidado la deja cerrada, no abierta |
| Desbloquear una sesión revocada la libera | La revocación queda registrada y los falsos positivos se pueden corregir |
| Una regla que llega con una actualización viene apagada | Actualizar no debe empezar a puntuar con algo que ningún operador eligió |
| Las sesiones de la consola se guardan en el servidor | Cerrar una tiene efecto en el siguiente request |
| Las contraseñas usan `scrypt`, no `bcrypt` | Exige mucha memoria, viene incluido en Node y no necesita compilación nativa |
