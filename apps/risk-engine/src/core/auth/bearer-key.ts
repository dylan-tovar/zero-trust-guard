import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/** Hashes the expected key once, so every later comparison costs the same. */
export function bearerKeyChecker(expected: string | undefined): (authorization: unknown) => boolean {
  // No key configured: nothing can match. An empty hash never equals the digest of a real value.
  const wanted = expected ? digest(expected) : undefined;
  return (authorization) => {
    const match = typeof authorization === 'string' ? /^Bearer (.+)$/.exec(authorization) : null;
    if (!wanted || !match) return false;
    // Both sides are hashed, so the comparison takes the same time whatever the length or content sent.
    return timingSafeEqual(digest(match[1]!), wanted);
  };
}
