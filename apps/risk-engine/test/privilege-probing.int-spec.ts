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

const policy: PolicyContent = {
  ...REFERENCE_POLICY,
  rules: { ...REFERENCE_POLICY.rules, privilegeProbing: { enabled: true, points: 40, threshold: 3, windowSeconds: 60 } },
};
/** The application refuses the session's request for admin item `i`. */
const refused = (sid: string, i: number, over: Partial<EventInput> = {}): EventInput => ({
  sid,
  sub: `user-${sid}`,
  ip: '198.51.100.40',
  path: `/admin/users/${i}`,
  status: 403,
  sensitive: true,
  ...over,
});
const incidents = (t: TestEngine, sid: string) => t.db.pool.query('SELECT action, score, rules FROM engine.incidents WHERE sid = $1', [sid]);

describe('privilege probing (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    sent = 0;
    t = await bootTestEngine({}, policy);
  });
  afterAll(() => t.close());

  it('lowers the score of a session refused on three sensitive resources, and says why', async () => {
    await deliver(t, refused('s_probe', 1), refused('s_probe', 2));
    expect((await incidents(t, 's_probe')).rows).toHaveLength(0);
    await deliver(t, refused('s_probe', 3));

    const { rows } = await incidents(t, 's_probe');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'penalize', score: 60 });
    expect(rows[0].rules).toMatchObject([{ rule: 'privilegeProbing', points: 40, detail: { distinctResources: 3 } }]);
  });

  it('does not touch a session refused three times on routes that are not sensitive', async () => {
    await deliver(t, refused('s_plain', 1, { sensitive: undefined }), refused('s_plain', 2, { sensitive: undefined }), refused('s_plain', 3, { sensitive: undefined }));
    expect((await incidents(t, 's_plain')).rows).toHaveLength(0);
  });
});
