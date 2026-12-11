import { query } from './format.ts';

const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

/** Where a top-bar search goes: incidents of that address if it looks like one, otherwise of that session. */
export function searchTarget(text: string): string | undefined {
  const value = text.trim().slice(0, 200);
  if (value === '') return undefined;
  const isAddress = IPV4.test(value) || (value.includes(':') && /^[0-9a-fA-F:.]+$/.test(value));
  return `/incidents${query(isAddress ? { ip: value } : { sid: value })}`;
}
