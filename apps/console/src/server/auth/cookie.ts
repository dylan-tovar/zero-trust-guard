/**
 * The session cookie. In production it is `Secure` and carries the `__Host-` prefix, which makes browsers
 * refuse it unless it was set over HTTPS for this exact host, with no `Domain` and `Path=/`. In development
 * there is no HTTPS, so the prefix and `Secure` are dropped.
 */
const production = (): boolean => process.env.NODE_ENV === 'production';

export const sessionCookieName = (): string => (production() ? '__Host-ztg_console' : 'ztg_console');

export const sessionCookieOptions = (expires: Date) =>
  ({ httpOnly: true, secure: production(), sameSite: 'strict', path: '/', expires }) as const;
