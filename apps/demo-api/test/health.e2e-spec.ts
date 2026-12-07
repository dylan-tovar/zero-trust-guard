import { ZERO_TRUST_OPTIONS, ZeroTrustGuard } from '@dylantovar/zero-trust-guard';
import { bootTestApp, type TestApp } from './support/test-app.js';

describe('GET /health (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await bootTestApp();
  });
  afterAll(() => t.close());

  it('answers ok without credentials, with the SDK loaded in full mode', async () => {
    expect(t.app.get(ZeroTrustGuard)).toBeInstanceOf(ZeroTrustGuard);
    expect(t.app.get(ZERO_TRUST_OPTIONS)).toMatchObject({ mode: 'full' });

    const res = await fetch(`${t.baseUrl}/health`);
    expect([res.status, await res.json()]).toEqual([200, { status: 'ok' }]);
  });

  it('echoes a correlation id on every response', async () => {
    const res = await fetch(`${t.baseUrl}/health`);
    expect(res.headers.get('x-correlation-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers errors with the shared { error, reason } shape', async () => {
    const res = await fetch(`${t.baseUrl}/nope`);
    expect([res.status, await res.json()]).toEqual([404, { error: 'not_found', reason: 'not_found' }]);
  });
});
