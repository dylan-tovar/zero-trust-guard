import { FakeSignals } from '../../test/support/fake-signals.js';
import type { GuardEvent } from './event.js';
import { DEFAULT_POLICY, type Policy } from './policy.js';
import { evaluateRules } from './rules.js';

// The mechanics are tested with values of their own, so calibrating the defaults does not rewrite these tests.
const policy: Policy = {
  ...DEFAULT_POLICY,
  rules: {
    ...DEFAULT_POLICY.rules,
    enumeration: { enabled: true, points: 30, threshold: 10, windowSeconds: 60 },
    repeatedFailures: { enabled: true, points: 20, threshold: 10, windowSeconds: 60 },
  },
  version: 1,
  author: 'test',
  reason: null,
  createdAt: new Date(0),
};
const SID = 's_81';
let n = 0;
const event = (over: Partial<GuardEvent> = {}): GuardEvent => ({
  eventId: `e_${(n += 1)}`,
  ts: '2026-12-05T15:00:01Z',
  sid: SID,
  ip: '203.0.113.7',
  userAgent: 'curl/8',
  method: 'GET',
  path: '/orders/1',
  status: 200,
  ...over,
});

describe('evaluateRules', () => {
  let signals: FakeSignals;
  const run = (e: GuardEvent, p: Policy = policy) => evaluateRules(e, SID, p, signals, new Date('2026-12-05T15:00:01Z'));
  beforeEach(() => {
    signals = new FakeSignals();
  });

  describe('replay', () => {
    it('takes 50 points and records why', async () => {
      const [f] = await run(event({ status: 401, reason: 'replay' }));
      expect(f).toMatchObject({ rule: 'replay', points: 50, at: '2026-12-05T15:00:01.000Z', detail: { seen: 1 } });
      expect(f!.detail.eventId).toMatch(/^e_/);
    });

    it('takes the points once per window, then again after it', async () => {
      const replay = () => run(event({ status: 401, reason: 'replay' }));
      expect(await replay()).toHaveLength(1);
      signals.advance(30);
      expect(await replay()).toHaveLength(0);
      signals.advance(31);
      expect(await replay()).toHaveLength(1);
    });

    it('ignores other reasons', async () => {
      expect(await run(event({ status: 401, reason: 'invalid_dpop' }))).toEqual([]);
    });
  });

  describe('enumeration', () => {
    const miss = (i: number, status = 404) => run(event({ path: `/orders/${i}`, status, reason: 'not_owner' }));

    it('fires on the tenth distinct refused resource, not before', async () => {
      for (let i = 1; i <= 9; i += 1) expect((await miss(i)).map((f) => f.rule)).not.toContain('enumeration');
      const fired = await miss(10);
      expect(fired.find((f) => f.rule === 'enumeration')).toMatchObject({ points: 30, detail: { distinctResources: 10 } });
    });

    it('counts 403 and 404 alike', async () => {
      for (let i = 1; i <= 9; i += 1) await miss(i, i % 2 ? 403 : 404);
      expect((await miss(10, 403)).map((f) => f.rule)).toContain('enumeration');
    });

    it('does not count the same resource twice, or successful reads', async () => {
      for (let i = 0; i < 30; i += 1) await run(event({ path: '/orders/1', status: 404 }));
      for (let i = 1; i <= 30; i += 1) await run(event({ path: `/orders/${i}`, status: 200 }));
      signals.advance(0);
      expect((await run(event({ path: '/orders/1', status: 404 }))).map((f) => f.rule)).not.toContain('enumeration');
    });

    it('forgets resources older than the window', async () => {
      for (let i = 1; i <= 9; i += 1) await miss(i);
      signals.advance(61);
      expect((await miss(10)).map((f) => f.rule)).not.toContain('enumeration');
    });

    it('tells apart resources that differ only in the query string, through `resource`', async () => {
      const probe = (i: number) => run(event({ path: '/orders', resource: `r_${i}`, status: 404 }));
      for (let i = 1; i <= 9; i += 1) expect((await probe(i)).map((f) => f.rule)).not.toContain('enumeration');
      expect((await probe(10)).find((f) => f.rule === 'enumeration')).toMatchObject({ detail: { distinctResources: 10 } });
    });

    it('still counts one resource once when its `resource` repeats', async () => {
      for (let i = 0; i < 30; i += 1) await run(event({ path: '/orders', resource: 'r_1', status: 404 }));
      expect((await run(event({ path: '/orders', resource: 'r_1', status: 404 }))).map((f) => f.rule)).not.toContain('enumeration');
    });
  });

  describe('repeatedFailures', () => {
    const fail = (status = 400) => run(event({ status }));

    it('fires on the tenth consecutive client error', async () => {
      for (let i = 1; i <= 9; i += 1) expect(await fail()).toEqual([]);
      expect(await fail()).toMatchObject([{ rule: 'repeatedFailures', points: 20, detail: { consecutiveErrors: 10 } }]);
    });

    it('is broken by a success', async () => {
      for (let i = 0; i < 9; i += 1) await fail();
      await run(event({ status: 200 }));
      expect(await fail()).toEqual([]);
    });

    it('ignores server errors: they neither count nor break the run', async () => {
      for (let i = 0; i < 9; i += 1) await fail();
      await run(event({ status: 503 }));
      expect(await fail()).toHaveLength(1);
    });
  });

  describe('repeatedFailures and a client that gave up', () => {
    // A 499 (the client left before the answer) and a 408 are not the session being refused.
    it('does not count a client that left or timed out, and does not let it break the run', async () => {
      for (let i = 0; i < 20; i += 1) {
        expect(await run(event({ status: 499 }))).toEqual([]);
        expect(await run(event({ status: 408 }))).toEqual([]);
      }
      for (let i = 0; i < 9; i += 1) await run(event({ status: 400 }));
      await run(event({ status: 499 }));
      expect(await run(event({ status: 400 }))).toMatchObject([{ rule: 'repeatedFailures', detail: { consecutiveErrors: 10 } }]);
    });
  });

  describe('networkChange', () => {
    it('treats the first sighting as a baseline', async () => {
      expect(await run(event())).toEqual([]);
      expect(await run(event())).toEqual([]);
    });

    it('takes 10 points when the IP changes', async () => {
      await run(event());
      expect(await run(event({ ip: '198.51.100.9' }))).toMatchObject([{ rule: 'networkChange', points: 10 }]);
    });

    it('takes 10 points when the user agent changes', async () => {
      await run(event());
      expect(await run(event({ userAgent: 'Mozilla/5.0' }))).toMatchObject([{ rule: 'networkChange', points: 10 }]);
    });

    it('does not punish a legitimate change twice: the new place becomes the baseline', async () => {
      await run(event());
      await run(event({ ip: '198.51.100.9' }));
      expect(await run(event({ ip: '198.51.100.9' }))).toEqual([]);
    });
  });

  it('skips a disabled rule', async () => {
    const off: Policy = { ...policy, rules: { ...policy.rules, replay: { ...policy.rules.replay, enabled: false } } };
    expect(await run(event({ status: 401, reason: 'replay' }), off)).toEqual([]);
  });

  it('can fire several rules on one event', async () => {
    const p: Policy = { ...policy, rules: { ...policy.rules, enumeration: { ...policy.rules.enumeration, threshold: 1 }, repeatedFailures: { ...policy.rules.repeatedFailures, threshold: 1 } } };
    expect((await run(event({ status: 404 }), p)).map((f) => f.rule).sort()).toEqual(['enumeration', 'repeatedFailures']);
  });

  it('follows the policy: a lower threshold fires sooner', async () => {
    const p: Policy = { ...policy, rules: { ...policy.rules, repeatedFailures: { ...policy.rules.repeatedFailures, threshold: 3, points: 7 } } };
    await run(event({ status: 400 }), p);
    await run(event({ status: 400 }), p);
    expect(await run(event({ status: 400 }), p)).toMatchObject([{ rule: 'repeatedFailures', points: 7 }]);
  });

  describe('rateAbuse', () => {
    const limited = () => run(event({ path: '/products', status: 429, reason: 'rate_limited' }));
    const firing = async () => (await limited()).find((f) => f.rule === 'rateAbuse');

    it('fires when the SDK has rate-limited the session `threshold` times in the window', async () => {
      for (let i = 1; i < policy.rules.rateAbuse.threshold; i += 1) expect(await firing()).toBeUndefined();
      expect(await firing()).toMatchObject({ points: policy.rules.rateAbuse.points, detail: { limited: policy.rules.rateAbuse.threshold } });
    });

    it('ignores a 429 the SDK did not give a rate reason, and a disabled rule', async () => {
      for (let i = 0; i < 30; i += 1) expect((await run(event({ status: 429 }))).map((f) => f.rule)).not.toContain('rateAbuse');
      const off: Policy = { ...policy, rules: { ...policy.rules, rateAbuse: { ...policy.rules.rateAbuse, enabled: false, threshold: 1 } } };
      expect((await run(event({ status: 429, reason: 'rate_limited' }), off)).map((f) => f.rule)).not.toContain('rateAbuse');
    });
  });

  describe('accountEnumeration', () => {
    const p: Policy = { ...policy, rules: { ...policy.rules, accountEnumeration: { enabled: true, points: 85, threshold: 12, windowSeconds: 60 } } };
    /** Session `sid` of user `sub` asks for order `i` and is refused. */
    const miss = async (sid: string, i: number, sub: string | null = 'user-1', settings: Policy = p) =>
      (await evaluateRules(event({ sid, sub: sub ?? undefined, path: `/orders/${i}`, status: 404 }), sid, settings, signals, new Date())).find(
        (f) => f.rule === 'accountEnumeration',
      );
    /** Four sessions refused two orders each: 8 for the account, under the threshold. */
    const spread = async () => {
      for (let i = 0; i < 8; i += 1) expect(await miss(`s_${i % 4}`, i)).toBeUndefined();
    };

    it('catches an enumeration spread over sessions that each stay under the session threshold', async () => {
      await spread();
      for (let i = 8; i < 11; i += 1) expect(await miss(`s_${i % 4}`, i)).toBeUndefined();
      expect(await miss('s_3', 11)).toMatchObject({ points: 85, detail: { distinctResources: 12, sessionResources: 3 } });
    });

    it('fires once per session that takes part', async () => {
      const fired: string[] = [];
      for (let i = 0; i < 24; i += 1) if (await miss(`s_${i % 4}`, i)) fired.push(`s_${i % 4}`);
      expect(fired.sort()).toEqual(['s_0', 's_1', 's_2', 's_3']);
    });

    it("spares a session of the same account that was refused less than three times: it may be the owner's", async () => {
      for (let i = 0; i < 12; i += 1) await miss(`s_${i % 4}`, i);
      expect(await miss('owner', 100)).toBeUndefined();
      expect(await miss('owner', 101)).toBeUndefined();
    });

    it('does not add up different accounts', async () => {
      for (let i = 0; i < 24; i += 1) expect(await miss(`s_${i % 4}`, i, `user-${i % 4}`)).toBeUndefined();
    });

    it('does nothing for an event without a user, or when disabled', async () => {
      const off: Policy = { ...p, rules: { ...p.rules, accountEnumeration: { ...p.rules.accountEnumeration, enabled: false } } };
      for (let i = 0; i < 24; i += 1) {
        expect(await miss('s_0', i, null)).toBeUndefined();
        expect(await miss('s_1', i, 'user-1', off)).toBeUndefined();
      }
    });

    it('blocks on its own with the default points', () => {
      expect(100 - DEFAULT_POLICY.rules.accountEnumeration.points).toBeLessThan(DEFAULT_POLICY.thresholds.blockBelow);
    });
  });

  describe('resourceWalk', () => {
    const p: Policy = { ...policy, rules: { ...policy.rules, resourceWalk: { enabled: true, points: 0, threshold: 5, windowSeconds: 60 } } };
    /** Reads item `i` under a route template, and gets it. */
    const read = async (i: number, over: Partial<GuardEvent> = {}, settings: Policy = p) =>
      (await run(event({ route: '/orders/:id', path: `/orders/${i}`, status: 200, ...over }), settings)).find((f) => f.rule === 'resourceWalk');

    it('catches many different resources read under one route template', async () => {
      for (let i = 0; i < 4; i += 1) expect(await read(i)).toBeUndefined();
      const found = await read(4);
      expect(found).toMatchObject({ rule: 'resourceWalk', points: 0, detail: { distinctResources: 5, route: '/orders/:id' } });
    });

    it('does not add up resources of different route templates', async () => {
      for (let i = 0; i < 4; i += 1) {
        expect(await read(i)).toBeUndefined();
        expect(await read(i, { route: '/invoices/:id', path: `/invoices/${i}` })).toBeUndefined();
      }
    });

    it('ignores the same resource asked again, refused ones and events without a route', async () => {
      for (let i = 0; i < 10; i += 1) {
        expect(await read(1)).toBeUndefined();
        expect(await read(i, { status: 404 })).toBeUndefined();
        expect(await read(i, { route: undefined })).toBeUndefined();
      }
    });

    it('counts a query string as a different resource', async () => {
      for (let i = 0; i < 4; i += 1) expect(await read(0, { resource: `hash_${i}` })).toBeUndefined();
      expect(await read(0, { resource: 'hash_4' })).toBeDefined();
    });

    it('does nothing when disabled', async () => {
      const off: Policy = { ...p, rules: { ...p.rules, resourceWalk: { ...p.rules.resourceWalk, enabled: false } } };
      for (let i = 0; i < 12; i += 1) expect(await read(i, {}, off)).toBeUndefined();
    });

    it('only observes with the default settings: it takes no points', () => {
      expect(DEFAULT_POLICY.rules.resourceWalk).toMatchObject({ enabled: true, points: 0 });
    });
  });

  describe('privilegeProbing', () => {
    const p: Policy = { ...policy, rules: { ...policy.rules, privilegeProbing: { enabled: true, points: 40, threshold: 3, windowSeconds: 60 } } };
    /** The application refuses the session's request for admin item `i`. */
    const probe = async (i: number, over: Partial<GuardEvent> = {}, settings: Policy = p) =>
      (await run(event({ sensitive: true, path: `/admin/users/${i}`, status: 403, ...over }), settings)).find((f) => f.rule === 'privilegeProbing');

    it('catches a session refused on several different sensitive resources, with far fewer than enumeration needs', async () => {
      expect(await probe(1)).toBeUndefined();
      expect(await probe(2)).toBeUndefined();
      expect(await probe(3)).toMatchObject({ rule: 'privilegeProbing', points: 40, detail: { distinctResources: 3 } });
    });

    it('ignores a route that is not sensitive, an answer that is not a 403, and what the SDK itself refused', async () => {
      for (let i = 0; i < 6; i += 1) {
        expect(await probe(i, { sensitive: undefined })).toBeUndefined();
        expect(await probe(i, { status: 404 })).toBeUndefined();
        expect(await probe(i, { status: 401 })).toBeUndefined();
        expect(await probe(i, { reason: 'low_score' })).toBeUndefined();
      }
    });

    it('counts the same resource once', async () => {
      for (let i = 0; i < 6; i += 1) expect(await probe(1)).toBeUndefined();
    });

    it('does nothing when disabled', async () => {
      const off: Policy = { ...p, rules: { ...p.rules, privilegeProbing: { ...p.rules.privilegeProbing, enabled: false } } };
      for (let i = 0; i < 6; i += 1) expect(await probe(i, {}, off)).toBeUndefined();
    });

    it('lowers the score without blocking on its own with the default points', () => {
      const { points } = DEFAULT_POLICY.rules.privilegeProbing;
      expect(100 - points).toBeGreaterThanOrEqual(DEFAULT_POLICY.thresholds.blockBelow);
    });

    // The docs promise these numbers: enumeration or replay with it blocks, repeated failures alone does not.
    it('blocks together with enumeration or replay, and not with repeated failures alone', () => {
      const { rules, thresholds } = DEFAULT_POLICY;
      const left = (other: keyof typeof rules) => 100 - rules.privilegeProbing.points - rules[other].points;
      expect(left('enumeration')).toBeLessThan(thresholds.blockBelow);
      expect(left('replay')).toBeLessThan(thresholds.blockBelow);
      expect(left('repeatedFailures')).toBeGreaterThanOrEqual(thresholds.blockBelow);
    });
  });

  it('records when the SDK saw the event, so a report can time each stage', async () => {
    const [f] = await run(event({ status: 401, reason: 'replay' }));
    expect(f!.detail.eventTs).toBe('2026-12-05T15:00:01Z');
  });
});
