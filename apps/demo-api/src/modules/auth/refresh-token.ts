import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits. The client keeps this value; the database never sees it. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** What is stored and looked up. A fast hash is right here: the input is already high-entropy. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
