import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * `sessionId` for `observe` and `rate-limit` in an app whose access tokens are
 * HS256 JWTs. The guard runs before your auth guards, so there is no `req.user`
 * yet: the signature is verified here. Never use claims you have not verified,
 * or a client could pick someone else's session and get it blocked.
 *
 * Usage: `sessionId: sessionIdFromHs256(config.getOrThrow('<your secret key>'))`
 */
export function sessionIdFromHs256(secret: string) {
  return (req: { headers: Record<string, string | string[] | undefined> }): string | undefined => {
    const authorization = req.headers.authorization;
    if (!secret || typeof authorization !== 'string') return undefined;
    const [header, payload, signature] = /^(?:Bearer|DPoP) ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization)?.slice(1) ?? [];
    if (!header || !payload || !signature) return undefined;

    const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined;

    try {
      const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
      if (decode(header).alg !== 'HS256') return undefined;
      const { sid, sub, exp } = decode(payload);
      if (typeof exp === 'number' && exp * 1000 <= Date.now()) return undefined;
      // The engine accepts only [A-Za-z0-9_.-]{1,128}; hashing `sub` also keeps emails out of its logs.
      if (typeof sid === 'string' && /^[\w.-]{1,128}$/.test(sid)) return sid;
      return typeof sub === 'string' ? createHash('sha256').update(sub).digest('base64url') : undefined;
    } catch {
      return undefined;
    }
  };
}
