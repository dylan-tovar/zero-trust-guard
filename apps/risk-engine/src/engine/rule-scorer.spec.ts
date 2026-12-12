import type { IncidentRepository } from '../adapters/postgres/incident.repository.js';
import type { RedisRuleSignals } from '../adapters/redis/rule-signals.js';
import type { ScoreStore } from '../adapters/redis/score-store.js';
import { FakeSignals } from '../../test/support/fake-signals.js';
import type { GuardEvent } from '../domain/event.js';
import { DEFAULT_POLICY, type Policy } from '../domain/policy.js';
import type { EnforcementService } from './enforcement.service.js';
import { RuleScorer } from './rule-scorer.js';

const policy: Policy = {
  ...DEFAULT_POLICY,
  thresholds: { ...DEFAULT_POLICY.thresholds, loginSprayAccounts: 2, loginStuffingIps: 2 },
  version: 1,
  author: 'test',
  reason: null,
  createdAt: new Date(0),
};
let n = 0;
const attempt = (account: string, ip: string): GuardEvent => ({
  eventId: `e_${(n += 1)}`,
  ts: '2026-12-05T15:00:01Z',
  ip,
  method: 'POST',
  path: '/auth/login',
  status: 401,
  login: true,
  account,
});

function setup() {
  const signals = new FakeSignals();
  const scores = { blockIpFor: vi.fn(async () => true), releaseIp: vi.fn(async () => true) };
  const enforcement = { loginStuffing: vi.fn(async () => true), ipBlocked: vi.fn(async () => true) };
  const scorer = new RuleScorer(signals as unknown as RedisRuleSignals, scores as unknown as ScoreStore, {} as IncidentRepository, enforcement as unknown as EnforcementService);
  return { scorer, scores, enforcement };
}

describe('RuleScorer: sign-in attempts', () => {
  it('reports credential stuffing once per window', async () => {
    const { scorer, enforcement } = setup();
    await scorer.score(attempt('victim', '198.51.100.1'), policy);
    await scorer.score(attempt('victim', '198.51.100.2'), policy);
    await scorer.score(attempt('victim', '198.51.100.3'), policy);
    expect(enforcement.loginStuffing).toHaveBeenCalledTimes(1);
  });

  it('gives the report another chance when it could not be recorded', async () => {
    const { scorer, enforcement } = setup();
    enforcement.loginStuffing.mockResolvedValueOnce(false);
    await scorer.score(attempt('victim', '198.51.100.1'), policy);
    await scorer.score(attempt('victim', '198.51.100.2'), policy);
    expect(enforcement.loginStuffing).toHaveBeenCalledTimes(1);
    await scorer.score(attempt('victim', '198.51.100.3'), policy);
    expect(enforcement.loginStuffing).toHaveBeenCalledTimes(2);
  });

  it('gives the block another chance when the address could not be blocked, and still raises the error', async () => {
    const { scorer, scores, enforcement } = setup();
    scores.blockIpFor.mockRejectedValueOnce(new Error('redis down'));
    await scorer.score(attempt('a1', '198.51.100.9'), policy);
    await expect(scorer.score(attempt('a2', '198.51.100.9'), policy)).rejects.toThrow('redis down');
    await scorer.score(attempt('a3', '198.51.100.9'), policy);
    expect(enforcement.ipBlocked).toHaveBeenCalledTimes(1);
  });

  it('undoes the block and gives the claim back when the record could not be written, so the next attempt does both again', async () => {
    const { scorer, scores, enforcement } = setup();
    enforcement.ipBlocked.mockResolvedValueOnce(false);
    await scorer.score(attempt('a1', '198.51.100.7'), policy);
    await scorer.score(attempt('a2', '198.51.100.7'), policy);
    expect(scores.releaseIp).toHaveBeenCalledWith('198.51.100.7');
    await scorer.score(attempt('a3', '198.51.100.7'), policy);
    expect(scores.blockIpFor).toHaveBeenCalledTimes(2);
    expect(enforcement.ipBlocked).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a block that already stands', async () => {
    const { scorer, scores, enforcement } = setup();
    scores.blockIpFor.mockResolvedValue(false);
    await scorer.score(attempt('a1', '198.51.100.8'), policy);
    await scorer.score(attempt('a2', '198.51.100.8'), policy);
    await scorer.score(attempt('a3', '198.51.100.8'), policy);
    expect(enforcement.ipBlocked).not.toHaveBeenCalled();
    expect(scores.blockIpFor).toHaveBeenCalledTimes(1);
  });
});
