import { BadRequestException } from '@nestjs/common';

/** Who is making a change and why. Every write to the internal API carries it, and the audit log keeps it. */
export interface WriteIntent {
  readonly operator: string;
  readonly reason: string;
}

const MAX_OPERATOR = 64;
const MAX_REASON = 500;
// Printable text only: these strings end up in the audit log and on screens.
function isPlain(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

function text(body: Record<string, unknown>, field: string, max: number): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim() === '') throw new BadRequestException(`${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new BadRequestException(`${field} must have at most ${max} characters`);
  if (!isPlain(trimmed)) throw new BadRequestException(`${field} must be plain text`);
  return trimmed;
}

/** Reads `operator` and `reason` from a JSON body. Throws 400 when either is missing or unusable. */
export function parseWriteIntent(body: unknown): WriteIntent {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException('a JSON object is required');
  const fields = body as Record<string, unknown>;
  return { operator: text(fields, 'operator', MAX_OPERATOR), reason: text(fields, 'reason', MAX_REASON) };
}
