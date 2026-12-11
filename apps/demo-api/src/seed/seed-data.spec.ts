import { PasswordHasher } from '../core/security/password-hasher.js';
import { ATTACKER_EMAIL, buildSeedData, DEMO_PASSWORD, LEGIT_USER_COUNT } from './seed-data.js';

// Every build hashes each user's password with scrypt (slow on purpose), and
// shared CI runners can exceed the 5 s default.
describe('buildSeedData', { timeout: 30_000 }, () => {
  const hasher = new PasswordHasher();

  it('produces exactly the same data on every call', async () => {
    expect(await buildSeedData(hasher)).toEqual(await buildSeedData(hasher));
  });

  it('has 30 legitimate users plus one attacker with valid credentials', async () => {
    const { users } = await buildSeedData(hasher);
    expect(users.filter((u) => !u.isAttacker)).toHaveLength(LEGIT_USER_COUNT);
    const attacker = users.filter((u) => u.isAttacker);
    expect(attacker.map((u) => u.email)).toEqual([ATTACKER_EMAIL]);
    expect(await hasher.verify(DEMO_PASSWORD, attacker[0]!.passwordHash)).toBe(true);
  });

  it('can seed more legitimate users with unique emails, keeping the first ones', async () => {
    const { users } = await buildSeedData(hasher, 45);
    const legit = users.filter((u) => !u.isAttacker);
    expect(legit).toHaveLength(45);
    expect(new Set(users.map((u) => u.email)).size).toBe(46);
    expect(legit.slice(0, 30)).toEqual((await buildSeedData(hasher)).users.slice(0, 30));
  });

  it('refuses a user count that is not a positive integer', async () => {
    await expect(buildSeedData(hasher, Number('many'))).rejects.toThrow('positive integer');
  });

  it('gives every user one account and several orders', async () => {
    const { users, accounts, orders } = await buildSeedData(hasher);
    for (const user of users) {
      expect(accounts.filter((a) => a.userId === user.id)).toHaveLength(1);
      expect(orders.filter((o) => o.userId === user.id).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('numbers orders 1..n with no gaps, owned by different users in sequence', async () => {
    const { orders } = await buildSeedData(hasher);
    expect(orders.map((o) => o.id)).toEqual(orders.map((_, i) => i + 1));
    const firstTwenty = new Set(orders.slice(0, 20).map((o) => o.userId));
    expect(firstTwenty.size).toBeGreaterThan(10);
  });

  it('keeps ids unique and every order owner a known user', async () => {
    const { users, accounts, orders } = await buildSeedData(hasher);
    const userIds = new Set(users.map((u) => u.id));
    expect(userIds.size).toBe(users.length);
    expect(new Set(accounts.map((a) => a.id)).size).toBe(accounts.length);
    expect(orders.every((o) => userIds.has(o.userId))).toBe(true);
  });
});
