import { describe, expect, it } from 'vitest';
import { dummyHash, hashPassword, verifyPassword } from './password-hasher.ts';

describe('password hashing', () => {
  it('accepts the right password and refuses another, with a different salt every time', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$N=32768,r=8,p=1\$/);
    expect(await verifyPassword('correct horse battery', a)).toBe(true);
    expect(await verifyPassword('correct horse batterz', a)).toBe(false);
    expect(await verifyPassword('', a)).toBe(false);
  });

  it('treats equivalent Unicode spellings as the same password', async () => {
    const stored = await hashPassword('café-password');
    expect(await verifyPassword('café-password', stored)).toBe(true);
  });

  it.each([
    ['an unknown scheme', 'bcrypt$N=32768,r=8,p=1$c2FsdA==$aGFzaA=='],
    ['missing parts', 'scrypt$N=32768,r=8,p=1'],
    ['garbage', 'not a hash'],
    ['an empty string', ''],
    ['a cost far beyond the cap, which would ask for gigabytes', 'scrypt$N=1073741824,r=8,p=1$c2FsdA==$aGFzaA=='],
  ])('refuses a stored value with %s, without throwing', async (_name, stored) => {
    expect(await verifyPassword('anything', stored)).toBe(false);
  });

  it('has a hash nobody can match, always the same one', async () => {
    const a = await dummyHash();
    expect(await dummyHash()).toBe(a);
    expect(await verifyPassword('', a)).toBe(false);
  });
});
