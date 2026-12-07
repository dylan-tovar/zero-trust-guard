import { describe, expect, it } from 'vitest';
import type { EngineApi } from '../adapters/engine-api.js';
import { ATTACKER_EMAIL } from '../adapters/seed-users.js';
import { TargetNotAllowedError, type Fetch } from '../config/targets.js';
import { runAbuse, type EnumerationSpec } from './abuse.js';

const spec: EnumerationSpec = { kind: 'enumeration', id: 'e', runs: 1, requests: 3, intervalMs: 20, order: 'sequential', validEvery: 0 };
const token = `x.${Buffer.from(JSON.stringify({ sid: 's1' })).toString('base64url')}.y`;

const run = (failure: Error) => {
  const fetch: Fetch = async (url) => {
    if (url.endsWith('/auth/login')) return Response.json({ access_token: token, refresh_token: 'r' });
    if (url.endsWith('/orders/1')) throw failure;
    return Response.json({}, { status: 404 });
  };
  return runAbuse(spec, {
    seed: 1,
    run: 0,
    origin: 'http://localhost:3100',
    data: { users: [], ordersByEmail: new Map([[ATTACKER_EMAIL, [9]]]) },
    engine: { incidents: async () => [] } as unknown as EngineApi,
    fetch,
  });
};

describe('runAbuse', () => {
  it('counts a request that failed on the network and finishes the run', { timeout: 10_000 }, async () => {
    await expect(run(new TypeError('fetch failed'))).resolves.toMatchObject({ requests: 2, failed: 1 });
  });

  it('still aborts when the target is not allowed', async () => {
    await expect(run(new TargetNotAllowedError('http://example.com', []))).rejects.toThrow(TargetNotAllowedError);
  });
});
