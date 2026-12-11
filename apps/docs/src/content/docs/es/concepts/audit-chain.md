---
title: Cadena de auditoría
description: Cómo se detecta la manipulación del registro de auditoría.
sidebar:
  order: 7
---

Un sistema de seguridad toma decisiones que después alguien puede discutir: a quién se bloqueó, quién lo desbloqueó, quién cambió las reglas. Una tabla común de base de datos se puede editar sin dejar rastro.

## Cada registro sella al anterior

`hash = SHA-256(hash anterior + este registro)`

```mermaid
flowchart LR
    A["Registro 1<br/>hash A"] --> B["Registro 2<br/>incluye A"] --> C["Registro 3<br/>incluye B"]
    C -.copia.-> D["Archivo de solo agregado<br/>en otro volumen"]
```

Si editas el registro 2, su hash cambia y el registro 3 deja de coincidir.

## Por qué una copia fuera de la base de datos

Alguien con acceso total a la base de datos podría reescribir **todos** los hashes, o cortar registros del final, y la cadena seguiría pareciendo consistente. Por eso el último hash se copia a un archivo de solo agregado en su propio volumen, y la verificación compara ambos.

| Manipulación | Se detecta |
| --- | --- |
| Se altera, borra o reordena un registro | Sí |
| Se recalcula la cadena entera | Sí, por la copia |
| Se cortan registros del final | Sí, por la copia |
| Registros escritos después de la última copia | Solo por la propia cadena |

Verifícala con `pnpm audit:verify` en el motor de riesgo.

Un registro se escribe en la misma transacción que el cambio que describe, así que existe si y solo si el cambio existe.
