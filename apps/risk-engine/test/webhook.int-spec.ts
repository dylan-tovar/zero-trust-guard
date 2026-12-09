import { PolicyRepository } from '../src/adapters/postgres/policy.repository.js';
import { DEFAULT_POLICY } from '../src/domain/policy.js';
import { PolicyProvider } from '../src/engine/policy-provider.js';
import { DELIVERY_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from '../src/webhook/signature.js';
import { eventually } from './support/eventually.js';
import { send } from './support/events.js';
import { startReceiver } from './support/receiver.js';
import { bootTestEngine, type TestEngine } from './support/test-engine.js';

const SECRET = 'webhook-secret-for-tests';

/** Boots an engine that blocks on a single replay and sends alerts to `url`. */
async function bootWith(url: string): Promise<TestEngine> {
  const t = await bootTestEngine({ WEBHOOK_URL: url, WEBHOOK_SECRET: SECRET, WEBHOOK_MAX_ATTEMPTS: '3', WEBHOOK_RETRY_BASE_MS: '10', WEBHOOK_TIMEOUT_MS: '500' });
  const policy = { ...DEFAULT_POLICY, rules: { ...DEFAULT_POLICY.rules, replay: { ...DEFAULT_POLICY.rules.replay, points: 100 } } };
  await t.app.get(PolicyRepository, { strict: false }).publish(policy, 'test');
  await t.app.get(PolicyProvider, { strict: false }).refresh();
  return t;
}
const block = (t: TestEngine, sid: string) => send(t, { sid, ip: '203.0.113.7', status: 401, reason: 'replay' });

describe('block webhook (integration)', () => {
  it('sends a signed alert with the incident, session, score, rules, action and time', async () => {
    const receiver = await startReceiver();
    const t = await bootWith(receiver.url);
    try {
      await block(t, 'w_1');
      await eventually(() => expect(receiver.requests).toHaveLength(1));
      const { headers, body } = receiver.requests[0]!;
      expect(verifySignature(SECRET, headers[SIGNATURE_HEADER] as string, Number(headers[TIMESTAMP_HEADER]), body, Math.floor(Date.now() / 1000))).toBe(true);
      const alert = JSON.parse(body);
      expect(alert).toMatchObject({ type: 'block', action: 'block_session', sid: 'w_1', ip: '203.0.113.7', score: 0, policyVersion: expect.any(Number) });
      expect(alert.incidentId).toEqual(expect.any(Number));
      expect(alert.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(alert.rules).toMatchObject([{ rule: 'replay', points: 100 }]);
      // What the alert names is what was recorded.
      const { rows } = await t.db.pool.query('SELECT id, action FROM engine.incidents WHERE sid = $1', ['w_1']);
      expect(rows).toEqual([{ id: String(alert.incidentId), action: 'block_session' }]);
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('tells the application which user was restricted, and until when', async () => {
    const receiver = await startReceiver();
    const t = await bootWith(receiver.url);
    try {
      for (const sid of ['w_u1', 'w_u2', 'w_u3']) await send(t, { sid, sub: 'auth0|42', status: 401, reason: 'replay' });
      await eventually(() => expect(receiver.requests.map((r) => JSON.parse(r.body).type)).toContain('user_restricted'));
      const alert = receiver.requests.map((r) => JSON.parse(r.body)).find((a) => a.type === 'user_restricted');
      expect(alert).toMatchObject({ action: 'restrict_user', sub: 'auth0|42', score: 50 });
      expect(Date.parse(alert.expiresAt)).toBeGreaterThan(Date.now());
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('does not sign with a different secret', async () => {
    const receiver = await startReceiver();
    const t = await bootWith(receiver.url);
    try {
      await block(t, 'w_2');
      await eventually(() => expect(receiver.requests).toHaveLength(1));
      const { headers, body } = receiver.requests[0]!;
      expect(verifySignature('another-secret', headers[SIGNATURE_HEADER] as string, Number(headers[TIMESTAMP_HEADER]), body, Math.floor(Date.now() / 1000))).toBe(false);
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('retries a failing receiver and keeps one delivery id across the attempts', async () => {
    const receiver = await startReceiver((n) => (n < 3 ? 503 : 200));
    const t = await bootWith(receiver.url);
    try {
      await block(t, 'w_3');
      await eventually(() => expect(receiver.requests).toHaveLength(3));
      expect(new Set(receiver.requests.map((r) => r.headers[DELIVERY_HEADER])).size).toBe(1);
      await new Promise((r) => setTimeout(r, 100));
      expect(receiver.requests).toHaveLength(3); // delivered on the third: no fourth try
      expect((await t.db.pool.query("SELECT 1 FROM engine.audit_log WHERE action = 'webhook_failed'")).rowCount).toBe(0);
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('gives up after the limit and writes the failure to the audit log, while the block stands', async () => {
    const receiver = await startReceiver(() => 500);
    const t = await bootWith(receiver.url);
    try {
      await block(t, 'w_4');
      await eventually(async () => {
        const { rows } = await t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'webhook_failed'");
        expect(rows).toHaveLength(1);
        expect(rows[0].content).toMatchObject({ attempts: 3, error: 'receiver answered 500' });
      });
      expect(receiver.requests).toHaveLength(3);
      expect(await t.redis.exists(`${t.redisPrefix}block:sid:w_4`)).toBe(1);
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('does not retry a refusal that will not change', async () => {
    const receiver = await startReceiver(() => 401);
    const t = await bootWith(receiver.url);
    try {
      await block(t, 'w_5');
      await eventually(async () => expect((await t.db.pool.query("SELECT 1 FROM engine.audit_log WHERE action = 'webhook_failed'")).rowCount).toBe(1));
      expect(receiver.requests).toHaveLength(1);
    } finally {
      await t.close();
      await receiver.close();
    }
  });

  it('treats an unreachable receiver as a failure, never as a crash', async () => {
    const receiver = await startReceiver();
    const url = receiver.url;
    await receiver.close(); // nothing listens there any more
    const t = await bootWith(url);
    try {
      await block(t, 'w_6');
      await eventually(async () => {
        const { rows } = await t.db.pool.query("SELECT content FROM engine.audit_log WHERE action = 'webhook_failed'");
        expect(rows[0].content.error).toBe('network error');
      });
      expect(await t.redis.exists(`${t.redisPrefix}block:sid:w_6`)).toBe(1);
    } finally {
      await t.close();
    }
  });
});
