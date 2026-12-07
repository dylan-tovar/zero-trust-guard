import { BadRequestException } from '@nestjs/common';

type Raw = Record<string, unknown>;

/** A query parameter that must be a single string when present. */
export function optionalText(query: Raw, name: string, max = 200): string | undefined {
  const value = query[name];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be a single value`);
  if (value.length > max) throw new BadRequestException(`${name} is too long`);
  // PostgreSQL cannot store a NUL byte, and no identifier or date has a control character.
  for (let i = 0; i < value.length; i += 1) if (value.charCodeAt(i) < 0x20) throw new BadRequestException(`${name} must be plain text`);
  return value;
}

export function optionalDate(query: Raw, name: string): Date | undefined {
  const value = optionalText(query, name, 64);
  if (value === undefined) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${name} must be an ISO date`);
  return date;
}

export function optionalInt(query: Raw, name: string, min: number, max: number): number | undefined {
  const value = optionalText(query, name, 16);
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) throw new BadRequestException(`${name} must be an integer from ${min} to ${max}`);
  return n;
}

export function optionalOneOf<T extends string>(query: Raw, name: string, allowed: readonly T[]): T | undefined {
  const value = optionalText(query, name, 32);
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw new BadRequestException(`${name} must be one of: ${allowed.join(', ')}`);
  return value as T;
}
