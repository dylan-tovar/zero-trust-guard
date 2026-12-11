---
title: Límites de tasa y bloqueos
description: Los dos limitadores y cómo se bloquean sesiones y direcciones.
sidebar:
  order: 5
---

Un **límite de tasa** dice "más despacio" (429) y se libera solo. Un **bloqueo** dice "no" (403) y dura hasta que expira o un operador lo levanta.

## Dos limitadores

| Limitador | Dónde | Por defecto | Función |
| --- | --- | --- | --- |
| Pre-límite por IP | En la memoria de cada proceso | 1000 cada 60 s (`limit × 10`) | Rechazar una avalancha antes de gastar CPU en firmas |
| Límite de tasa | Redis | 100 cada 60 s, por sesión, o por IP si no hay sesión | El límite real, compartido por todas las instancias |

Los dos usan ventanas fijas: la cuenta empieza con el primer request y se reinicia cuando termina la ventana. Por eso un cliente puede enviar casi el doble del límite alrededor de un reinicio.

### Ajusta el límite

100 requests por minuto es un punto de partida, no un valor medido. Le sirve a un usuario común, pero un frontend que hace 15 llamadas por pantalla lo alcanza en unas siete pantallas. Quédate en `observe`, ejecuta [`readiness`](/zero-trust-guard/es/guides/rollout/) y ajusta `rate.limit` antes de pasar a `rate-limit`.

### Por qué una ventana fija

Una ventana deslizante cuenta siempre "los últimos 60 segundos", así que no tiene ese pico en el reinicio. A cambio, tiene que guardar más datos y agranda el script de Redis. La ventana fija necesita un solo contador. El límite está para frenar abusos, no para cobrar por consumo, así que la imprecisión importa poco, y el script que corre en **cada request** se mantiene chico y barato.

El pre-límite es por proceso, así que con cuatro instancias es hasta cuatro veces más permisivo. Es aceptable porque el límite que cuenta está en Redis.

## Bloqueos

Los escribe el motor de riesgo y el guard los lee en el siguiente request.

| Bloqueo | Cuándo ocurre |
| --- | --- |
| Sesión | Su [puntaje de confianza](/zero-trust-guard/es/concepts/trust-score/) cae por debajo de 20 |
| Dirección | Se bloqueó a 3 usuarios distintos desde ella en una hora **y** son al menos la mitad de los usuarios vistos ahí, o se bloqueó a 20 sin importar la proporción |

Un usuario cuyas sesiones se bloquean 3 veces en 24 horas queda **restringido**: sus sesiones nuevas no pueden puntuar más de 50 durante 24 horas. Esto necesita el modo `full`, donde se conoce al usuario. Restringir en lugar de bloquear impide que una contraseña robada deje afuera a su dueño.

Una dirección la comparte toda una oficina, universidad o red móvil. Exigir varios usuarios, y una proporción grande de ellos, evita que un solo usuario malo deje afuera a todos los demás.

## Buenas y malas prácticas

| Haz | No hagas |
| --- | --- |
| Configurar la confianza en tu proxy (`trust proxy` en Express) para que `req.ip` sea el cliente | Confiar en cualquier proxy: los clientes podrían elegir su propia IP |
| Tomar el id de sesión del token verificado | Leerlo de un header, cookie o body: el cliente puede rotarlo para esquivar bloqueos |
