import { describe, expect, it } from 'vitest';
import { searchTarget } from './search.ts';

describe('searchTarget', () => {
  it('sends an IPv4 or IPv6 address to the address filter', () => {
    expect(searchTarget('203.0.113.24')).toBe('/incidents?ip=203.0.113.24');
    expect(searchTarget('2001:db8::1')).toBe('/incidents?ip=2001%3Adb8%3A%3A1');
  });

  it('sends anything else to the session filter, trimmed and encoded', () => {
    expect(searchTarget('  af9d9086-ac41-4c1e-9b0e-1d2f3a4b5c6d ')).toBe('/incidents?sid=af9d9086-ac41-4c1e-9b0e-1d2f3a4b5c6d');
    expect(searchTarget('a&b=1')).toBe('/incidents?sid=a%26b%3D1');
  });

  it('goes nowhere for an empty search', () => {
    expect(searchTarget('')).toBeUndefined();
    expect(searchTarget('   ')).toBeUndefined();
  });
});
