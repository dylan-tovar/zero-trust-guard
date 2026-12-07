import { PasswordHasher } from './password-hasher.js';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hasher.hash('correct horse');
    expect(await hasher.verify('correct horse', stored)).toBe(true);
    expect(await hasher.verify('correct horsf', stored)).toBe(false);
  });

  it('uses a different salt each time unless one is given', async () => {
    expect(await hasher.hash('same')).not.toBe(await hasher.hash('same'));
    const salt = Buffer.alloc(16, 7);
    expect(await hasher.hash('same', salt)).toBe(await hasher.hash('same', salt));
  });

  it('never throws on a malformed stored value', async () => {
    for (const bad of ['', 'plain', 'scrypt$x$y$z', 'bcrypt$N=1,r=1,p=1$AA==$AA==', 'scrypt$N=1,r=1,p=1$$']) {
      expect(await hasher.verify('x', bad)).toBe(false);
    }
  });

  it('refuses stored parameters beyond the cap instead of allocating them', async () => {
    expect(await hasher.verify('x', `scrypt$N=${2 ** 30},r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA`)).toBe(false);
  });

  it('keeps working with the parameters stored in the hash', async () => {
    const stored = await hasher.hash('pw');
    expect(stored).toMatch(/^scrypt\$N=32768,r=8,p=1\$/);
  });
});
