/**
 * The session cookie. In production it is `Secure` and carries the `__Host-` prefix, which makes browsers
 * refuse it unless it was set over HTTPS for this exact host, with no `Domain` and `Path=/`. In development
 * there is no HTTPS, so the prefix and `Secure` are dropped.
 *
 * `CONSOLE_INSECURE_COOKIE=true` drops them too, for a production build served over plain HTTP on this
 * machine (the local Compose stack): Safari does not keep `Secure` cookies on `http://localhost`.
 */
const secureCookie = (): boolean => process.env.NODE_ENV === 'production' && process.env.CONSOLE_INSECURE_COOKIE !== 'true';

export const sessionCookieName = (): string => (secureCookie() ? '__Host-ztg_console' : 'ztg_console');

export const sessionCookieOptions = (expires: Date) =>
  ({ httpOnly: true, secure: secureCookie(), sameSite: 'strict', path: '/', expires }) as const;
