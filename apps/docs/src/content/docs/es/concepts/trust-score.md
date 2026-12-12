---
title: Puntaje de confianza
description: Cómo el motor de riesgo convierte el comportamiento en un número, y qué exige cada ruta.
sidebar:
  order: 6
---

Cada sesión empieza en **100**. El comportamiento sospechoso resta puntos, el tiempo sin incidentes los devuelve, y cada ruta dice cuántos necesita.

```ts
@MinTrustScore(70)
@Post('transfers')
transfer() {}
```

Una sesión en 50 todavía puede leer, pero no transferir. Esa es la ventaja de un puntaje frente a un sí o no: la respuesta es proporcional al riesgo de la acción.

## Por qué reglas y no machine learning

Un detector de anomalías aprende cómo es el tráfico normal y marca lo que se desvía. Puede detectar ataques que nadie previó. Este proyecto usa reglas fijas, por dos razones:

- **No hay tráfico de producción con qué entrenar.** Un modelo es tan bueno como los datos de los que aprendió.
- **Un bloqueo tiene que poder explicarse.** El operador necesita ver por qué se bloqueó una sesión para decidir si lo levanta. Una regla lo dice con exactitud: "8 rutas distintas rechazadas en 60 segundos".

El precio: quien conozca los umbrales puede quedarse por debajo.

## Reglas por defecto

| Regla | Se activa cuando | Puntos |
| --- | --- | --- |
| `replay` | Se reutiliza una prueba | 50 |
| `enumeration` | 8 recursos distintos responden 403 o 404 en 60 s | 60 |
| `repeatedFailures` | 8 errores de cliente seguidos, sin ningún éxito entre medio. Un cliente que se rindió (408, 499) no cuenta ni corta la racha | 25 |
| `rateAbuse` | Se alcanza el límite de tasa 10 veces en 60 s | 65 |
| `accountEnumeration` | 12 recursos distintos responden 403 o 404 en 60 s sumando todas las sesiones de un usuario; solo pierden puntos las sesiones con 3 o más propias | 85 |
| `privilegeProbing` | 3 recursos distintos de rutas sensibles responden 403 en 60 s | 40 |
| `resourceWalk` | 30 recursos distintos de una misma plantilla de ruta responden 2xx en 60 s | 0 (solo observa) |
| `networkChange` | La sesión cambia de IP o de user agent | 10 |

Un recurso es la ruta más su query string, así que `/orders?id=1` y `/orders?id=2` son dos. El SDK le manda al motor solo un hash corto de ambos, nunca la query, que puede llevar secretos. Un SDK anterior a este cambio envía solo la ruta, así que esos requests siguen contando como uno.

La contracara: un cliente que pide una y otra vez una misma ruta rechazada con una query que cambia en cada request (un timestamp para saltarse la caché, un término de búsqueda, un número de página) cuenta como muchos recursos y puede llegar al umbral sin ser un atacante. Si una ruta se comporta así, suba los umbrales o agregue la dirección del cliente a la allowlist.

Cada regla se activa **una vez por sesión y ventana**, así que una ráfaga resta sus puntos una sola vez, no una por request. Los errores del servidor (5xx) nunca se le cargan a la sesión.

## Sondeo de privilegios

Un 403 en una ruta de administración dice más que un 404 en cualquier ruta: la sesión pidió algo protegido. `privilegeProbing` se activa cuando **3 recursos distintos de rutas marcadas como sensibles** (`@MinTrustScore`) responden 403 en 60 s, y quita 40 puntos. Por sí sola baja el puntaje a 60 sin bloquear. Junto con `enumeration` (60) o `replay` (50) bloquea; con `repeatedFailures` (25) solo deja 35, que no bloquea.

- Solo cuenta los 403 que devuelve **su aplicación**. Un rechazo del SDK, como un puntaje bajo, tiene su propio motivo y no se cuenta dos veces.
- Un 401 no cuenta: es un inicio de sesión fallido, no un sondeo de privilegios.
- Necesita un SDK que informe la ruta como sensible. Con uno más antiguo la regla nunca se activa.
- Una política guardada antes de la regla la conserva desactivada.

## Recorrido de recursos

`enumeration` solo ve las peticiones rechazadas. El caso más grave es el recorrido de identificadores que sí recibe respuesta: `/orders/1`, `/orders/2`, `/orders/3`... todas con 200 y con datos ajenos. `resourceWalk` cuenta los recursos distintos que una sesión lee bajo **una misma plantilla de ruta** (`/orders/:id`) y se activa con 30 en 60 s.

- **No quita puntos por defecto**: registra el incidente y deja el puntaje intacto. Una persona que lista mucho también lee muchos recursos, así que asigne puntos en la página Reglas solo después de ver cómo es su tráfico.
- Las plantillas de ruta distintas no se suman, y el mismo recurso pedido de nuevo cuenta una vez.
- Necesita la plantilla de ruta, así que no actúa si el SDK no pudo asociar la petición a una ruta.
- No detecta identificadores consecutivos ni se configura por ruta: un solo umbral vale para todas.
- Una política guardada antes de la regla la conserva desactivada.

## Enumeración repartida entre sesiones

Las demás reglas cuentan por sesión, así que un atacante podía repartir una búsqueda entre varias sesiones y dejar cada una por debajo del umbral. `accountEnumeration` suma las rutas rechazadas de todas las sesiones de un mismo usuario (el `sub` del token).

- Una sesión solo pierde puntos cuando tiene **3 rutas rechazadas propias**. El dueño real de la cuenta, que se cruza con un link roto mientras otro está atacando, no se ve afectado.
- Los puntos se restan en el **siguiente request rechazado** de la sesión. Una sesión que ya dejó de pedir conserva su puntaje.
- No suma usuarios **distintos**.

En una instalación existente la regla llega apagada: publica una política desde la consola para activarla.

## Password spraying al iniciar sesión

Un inicio de sesión no tiene sesión, así que no hay puntaje que bajar. Marque la ruta que verifica credenciales con `@LoginRoute({ account: (req) => req.body?.email })` en lugar de `@Public()`: sigue sin pedir token, y el SDK reporta cada intento con un hash de la cuenta, nunca la cuenta.

Cuando **10 cuentas distintas** fallan al iniciar sesión desde una misma dirección en 60 s (`loginSprayAccounts`, `loginSprayWindowSeconds`), el motor bloquea la **dirección** durante `ipBlockSeconds` y registra el motivo. Un intento cuenta como fallido cuando la aplicación responde con un 4xx. Un 408, un 429, un 499 (el cliente se fue antes de la respuesta) y los rechazos del propio SDK no cuentan, y una dirección de la allowlist nunca se bloquea. Con `loginSprayAccounts` en `0` se desactiva; una política guardada antes de esta regla empieza con ella desactivada.

Una dirección no siempre es una persona. Una oficina o un operador móvil pone a muchos usuarios detrás de una misma dirección, así que si su proveedor de identidad falla y responde 401 a diez de ellos en un minuto, se bloquea toda la dirección durante una hora. Agregue a la allowlist las direcciones que sabe compartidas, o suba `loginSprayAccounts`.

Nunca bloquea una **cuenta**: fallar a propósito permitiría a un atacante dejar fuera a sus víctimas.

La forma opuesta, el **credential stuffing**, es que muchas direcciones fallen sobre una misma cuenta: `loginStuffingIps` (10) direcciones distintas en `loginStuffingWindowSeconds` (60 s). El motor solo lo **reporta**, como un registro `login_stuffing` en el [registro de auditoría](/zero-trust-guard/concepts/audit-chain/) con un hash de la cuenta. No tiene sesión, dirección ni usuario de donde colgar un incidente, así que no crea incidente ni envía webhook. Qué hacer después (pedir un segundo factor, forzar un cambio de contraseña) lo decide la aplicación. Con `loginStuffingIps` en `0` se desactiva.

## Bloqueo y recuperación

Por debajo de **20** la sesión se bloquea y se revoca. Con los valores por defecto, eso suele requerir dos señales: por ejemplo, enumeración (60) más fallos repetidos (25) deja 15. La excepción es `accountEnumeration` (85), que bloquea sola porque ya exige que tanto el usuario como la sesión estén recorriendo identificadores.

Sin señales nuevas, una sesión recupera **5 puntos por minuto**. Una sesión revocada no se recupera; un operador puede liberarla.

## Lo que se paga

- Un cliente legítimo que reintenta a ciegas contra el límite de tasa termina con la sesión bloqueada.
- Un atacante lo bastante lento se queda por debajo de los umbrales. El [benchmark](/zero-trust-guard/es/results/benchmark/#dónde-se-escapa-un-atacante) muestra dónde.
- Un atacante que reparte la búsqueda entre varias cuentas, con pocos requests cada una, no se detecta.

Los valores por defecto se calibraron con el [banco de pruebas](https://github.com/dylan-tovar/zero-trust-guard/blob/main/docs/bench/README.md) del proyecto, no con tráfico de producción. Compruébalos contra el tuyo.
