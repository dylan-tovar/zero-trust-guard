import { setTimeout as sleep } from 'node:timers/promises';
import { DemoSession, send } from '../adapters/demo-session.js';
import { ATTACKER_EMAIL, type DemoData } from '../adapters/seed-users.js';
import type { Fetch } from '../config/targets.js';

export interface MemoryCheck {
  readonly name: string;
  readonly passed: boolean;
}

interface Context {
  readonly origin: string;
  readonly data: DemoData;
  readonly fetch: Fetch;
}

/** The engine works from events it receives in batches: this is the time it needs to catch up. */
const SETTLE_MS = 2_500;
const REQUEST_EVERY_MS = 100;

/** Asks for other users' orders until the session is blocked. Returns whether it was. */
async function enumerateUntilBlocked(session: DemoSession, email: string, data: DemoData): Promise<boolean> {
  const own = new Set(data.ordersByEmail.get(email) ?? []);
  for (let id = 1; id <= 80; id += 1) {
    if (own.has(id)) continue;
    if ((await session.get(`/orders/${id}`)).reason === 'blocked') return true;
    await sleep(REQUEST_EVERY_MS);
  }
  return false;
}

/** A sensitive route. The body is irrelevant: a refusal by the guard comes before it is read. */
const transfer = (session: DemoSession) =>
  send(() => session.client.fetch(`${session.origin}/transfers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));

/** One user gets a session blocked, logs in again, and repeats. */
export async function runRepeatOffender({ origin, data, fetch }: Context): Promise<MemoryCheck[]> {
  let blocked = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const session = await DemoSession.login(origin, ATTACKER_EMAIL, fetch);
    if (await enumerateUntilBlocked(session, ATTACKER_EMAIL, data)) blocked += 1;
    await sleep(SETTLE_MS);
  }
  const fresh = await DemoSession.login(origin, ATTACKER_EMAIL, fetch);
  const read = await fresh.get('/products');
  const sensitive = await transfer(fresh);
  return [
    { name: 'three sessions of one user were blocked', passed: blocked === 3 },
    { name: 'a fourth login can still read', passed: read.status === 200 },
    { name: 'a fourth login cannot make a transfer', passed: sensitive.reason === 'low_score' },
  ];
}

/** Three bad users and seven good ones, all behind the bench's single address. */
export async function runSharedAddress({ origin, data, fetch }: Context): Promise<MemoryCheck[]> {
  const bad = data.users.slice(0, 3);
  const good = await Promise.all(data.users.slice(3, 10).map((email) => DemoSession.login(origin, email, fetch)));
  for (const session of good) await session.get('/products');
  await sleep(SETTLE_MS);

  let blocked = 0;
  for (const email of bad) {
    if (await enumerateUntilBlocked(await DemoSession.login(origin, email, fetch), email, data)) blocked += 1;
  }
  await sleep(SETTLE_MS);
  const replies = await Promise.all(good.map((session) => session.get('/products')));
  return [
    { name: 'the three bad users were blocked', passed: blocked === 3 },
    { name: 'the seven users sharing their address were not', passed: replies.length === 7 && replies.every((r) => r.status === 200) },
  ];
}
