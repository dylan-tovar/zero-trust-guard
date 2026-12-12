import type { PolicyContent } from '../src/domain/policy.js';
import { send, settled, type EventInput } from './support/events.js';
import { REFERENCE_POLICY } from './support/reference-policy.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

let sent = 0;
async function deliver(t: TestEngine, ...events: EventInput[]): Promise<void> {
  expect((await send(t, ...events)).status).toBe(202);
  sent += events.length;
  await settled(t, sent);
}

const policy = (points: number): PolicyContent => ({
  ...REFERENCE_POLICY,
  rules: { ...REFERENCE_POLICY.rules, resourceWalk: { enabled: true, points, threshold: 5, windowSeconds: 60 } },
});
/** The session reads order `i` and is answered. */
const read = (sid: string, i: number): EventInput => ({ sid, sub: `user-${sid}`, ip: '198.51.100.30', path: `/orders/${i}`, status: 200 });
const incidents = (t: TestEngine, sid: string) => t.db.pool.query('SELECT action, rules FROM engine.incidents WHERE sid = $1', [sid]);
const blocked = async (t: TestEngine, sid: string) => (await t.redis.exists(`${t.redisPrefix}block:sid:${sid}`)) === 1;

describe('resource walk that only observes (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy(0));
  });
  afterAll(() => t.close());

  it('records the walk and takes nothing from the score', async () => {
    for (let i = 1; i <= 4; i += 1) await deliver(t, read('s_walk', i));
    expect((await incidents(t, 's_walk')).rows).toHaveLength(0);
    await deliver(t, read('s_walk', 5));

    const { rows } = await incidents(t, 's_walk');
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('penalize');
    expect(rows[0].rules).toMatchObject([{ rule: 'resourceWalk', points: 0, detail: { distinctResources: 5, route: '/orders/:id' } }]);
    expect(await blocked(t, 's_walk')).toBe(false);
  });
});

describe('resource walk with points (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy(100));
  });
  afterAll(() => t.close());

  it('blocks the session that walks the identifiers', async () => {
    for (let i = 1; i <= 5; i += 1) await deliver(t, read('s_block', i));
    expect(await blocked(t, 's_block')).toBe(true);
    expect((await incidents(t, 's_block')).rows.map((r) => r.action)).toContain('block_session');
  });
});
