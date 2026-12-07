import { describe, expect, it } from 'vitest';
import { newToken, safeEqual, sha256Hex } from './tokens.ts';

describe('tokens', () => {
  it('are long, unique, URL-safe, and stored as their hash', () => {
    const a = newToken();
    const b = newToken();
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(sha256Hex(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).not.toContain(a.token);
  });

  it('compare equal only when identical, whatever the length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    for (const other of ['abd', 'ab', 'abcd', '', 'ABC']) expect(safeEqual('abc', other)).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
});
