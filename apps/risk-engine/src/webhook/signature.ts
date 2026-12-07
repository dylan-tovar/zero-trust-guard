import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-ztg-signature';
export const TIMESTAMP_HEADER = 'x-ztg-timestamp';
export const DELIVERY_HEADER = 'x-ztg-delivery';

/** `sha256=<hex>` over `<unix seconds>.<body>`: the timestamp is signed too, so a captured alert cannot be replayed later. */
export function sign(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

/**
 * What a receiver should do with an alert. Exported so the receiving side can
 * reuse it: compare in constant time, and refuse an old timestamp.
 */
export function verifySignature(secret: string, header: string | undefined, timestamp: number, body: string, nowSeconds: number, toleranceSeconds = 300): boolean {
  if (!header || Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = Buffer.from(sign(secret, timestamp, body));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
