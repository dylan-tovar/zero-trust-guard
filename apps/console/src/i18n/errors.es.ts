/**
 * Spanish for the messages the server writes in English. Translated on the way to the screen, so the
 * validation code and the audit trail keep one language. `$1` is a captured value.
 */
export const ERRORS_ES: readonly (readonly [RegExp, string])[] = [
  [/Wrong username or password\./, 'Usuario o contraseña incorrectos.'],
  [/Too many failed attempts\. Wait a few minutes and try again\./, 'Demasiados intentos fallidos. Espera unos minutos y vuelve a intentar.'],
  [/This form is out of date\. Reload the page and try again\./, 'Este formulario está desactualizado. Recarga la página y vuelve a intentar.'],
  [/Someone published version (\S+) while you were editing\. Reload to see it, then make your change again\./, 'Alguien publicó la versión $1 mientras editabas. Recarga para verla y repite tu cambio.'],
  [/Nothing changed: those are the settings already in force\./, 'No cambió nada: esos son los valores que ya están en uso.'],
  [/Write a reason: it goes into the audit log next to your name\./, 'Escribe un motivo: queda en la auditoría junto a tu nombre.'],
  [/The reason is too long \((\d+) characters at most\)\./, 'El motivo es demasiado largo (máximo $1 caracteres).'],
  [/Choose whether to block a session or an address\./, 'Elige si quieres bloquear una sesión o una dirección.'],
  [/Write the address\./, 'Escribe la dirección.'],
  [/Write the session id\./, 'Escribe el id de sesión.'],
  [/That value is not valid\./, 'Ese valor no es válido.'],
  [/That does not look like an IP address\./, 'Eso no parece una dirección IP.'],
  [/The duration is a whole number of hours\./, 'La duración es un número entero de horas.'],
  [/A block lasts between 1 hour and 30 days \(720 hours\)\./, 'Un bloqueo dura entre 1 hora y 30 días (720 horas).'],
  [/^(.+) must be a whole number\./, '$1 debe ser un número entero.'],
];
