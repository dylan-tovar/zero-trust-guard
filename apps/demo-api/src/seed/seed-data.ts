import { createHash } from 'node:crypto';
import type { PasswordHasher } from '../core/security/password-hasher.js';

/** Every seeded user logs in with this password. It is synthetic and public on purpose. */
export const DEMO_PASSWORD = 'demo-password-1';
export const ATTACKER_EMAIL = 'attacker@demo.test';
export const LEGIT_USER_COUNT = 30;

const SEED = 20_261_205;
const EPOCH = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;

export interface SeedUser { id: string; email: string; displayName: string; passwordHash: string; isAttacker: boolean; createdAt: Date }
export interface SeedAccount { id: string; userId: string; balanceCents: number }
export interface SeedProduct { id: number; name: string; priceCents: number }
export interface SeedOrder { id: number; userId: string; totalCents: number; status: 'pending' | 'paid' | 'shipped'; createdAt: Date }
export interface SeedData { users: SeedUser[]; accounts: SeedAccount[]; products: SeedProduct[]; orders: SeedOrder[] }

const FIRST_NAMES = [
  'Ada', 'Alan', 'Grace', 'Linus', 'Margaret', 'Dennis', 'Barbara', 'Ken', 'Radia', 'Tim',
  'Sophie', 'Edsger', 'Hedy', 'Claude', 'Katherine', 'Donald', 'Frances', 'Brian', 'Shafi', 'Leslie',
  'Joan', 'Niklaus', 'Karen', 'Guido', 'Anita', 'Bjarne', 'Lynn', 'Rob', 'Vint', 'Whitfield',
];
const PRODUCTS: ReadonlyArray<readonly [string, number]> = [
  ['Notebook', 1_200], ['Mechanical keyboard', 8_900], ['USB-C cable', 900], ['Monitor stand', 4_500],
  ['Desk lamp', 3_200], ['Webcam', 6_400], ['Headphones', 12_900], ['Laptop sleeve', 2_700],
  ['Wireless mouse', 3_900], ['Docking station', 18_900], ['Whiteboard', 5_600], ['Cable organizer', 1_100],
];
const STATUSES = ['pending', 'paid', 'shipped'] as const;

/** Small deterministic PRNG (mulberry32): same seed, same sequence, on any machine. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A stable UUID derived from a label, so ids never change between runs. */
function stableUuid(label: string): string {
  const hex = createHash('sha256').update(`zero-trust-guard:${label}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The same data on every call with the same count: the legitimate users (30 by default), 1 attacker with valid
 * credentials, one account each, 12 products and orders with sequential ids.
 * Salts are derived from the email so the password hashes repeat too; real
 * accounts must never do that.
 */
export async function buildSeedData(hasher: PasswordHasher, legitUsers = LEGIT_USER_COUNT): Promise<SeedData> {
  if (!Number.isInteger(legitUsers) || legitUsers < 1) throw new Error('The number of legitimate users must be a positive integer');
  const random = mulberry32(SEED);
  const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

  const people = [
    ...Array.from({ length: legitUsers }, (_, i) => ({
      email: `user${String(i + 1).padStart(2, '0')}@demo.test`,
      displayName: FIRST_NAMES[i % FIRST_NAMES.length]!,
      isAttacker: false,
    })),
    { email: ATTACKER_EMAIL, displayName: 'Mallory', isAttacker: true },
  ];

  const users: SeedUser[] = await Promise.all(
    people.map(async (p, i) => ({
      id: stableUuid(`user:${p.email}`),
      email: p.email,
      displayName: p.displayName,
      isAttacker: p.isAttacker,
      createdAt: new Date(EPOCH + i * DAY),
      passwordHash: await hasher.hash(DEMO_PASSWORD, createHash('sha256').update(`salt:${p.email}`).digest().subarray(0, 16)),
    })),
  );

  const accounts: SeedAccount[] = users.map((u) => ({
    id: stableUuid(`account:${u.email}`),
    userId: u.id,
    balanceCents: between(100_000, 5_000_000),
  }));

  const products: SeedProduct[] = PRODUCTS.map(([name, priceCents], i) => ({ id: i + 1, name, priceCents }));

  // Owners are shuffled so ids interleave: enumerating 1, 2, 3... crosses every user.
  const owners = users.flatMap((u) => Array.from({ length: u.isAttacker ? 2 : between(3, 6) }, () => u.id));
  for (let i = owners.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [owners[i], owners[j]] = [owners[j]!, owners[i]!];
  }
  const orders: SeedOrder[] = owners.map((userId, i) => ({
    id: i + 1,
    userId,
    totalCents: between(500, 50_000),
    status: STATUSES[between(0, STATUSES.length - 1)]!,
    createdAt: new Date(EPOCH + (30 + i) * DAY / 4),
  }));

  return { users, accounts, products, orders };
}
