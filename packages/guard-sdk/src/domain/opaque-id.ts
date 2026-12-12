import { createHash } from 'node:crypto';

/**
 * A short, stable stand-in for a value that must not leave the process (an account, a query string): 16 hex
 * characters, 64 bits of a SHA-256. That is plenty to tell values apart within a window, and it matches what the risk
 * engine accepts as an identifier. It is not a token: nobody can use it to sign in.
 */
export const opaqueId = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 16);
