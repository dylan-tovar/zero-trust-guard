import { bootTestEngine, type TestEngine } from './support/test-engine.js';

describe('GET /health (integration)', () => {
  let t: TestEngine;
  beforeAll(async () => {
    t = await bootTestEngine();
  });
  afterAll(() => t.close());

  it('answers ok when Redis and PostgreSQL respond', async () => {
    const res = await fetch(`${t.baseUrl}/health`);
    expect([res.status, await res.json()]).toEqual([200, { status: 'ok' }]);
  });

  it('echoes a correlation id', async () => {
    const res = await fetch(`${t.baseUrl}/health`);
    expect(res.headers.get('x-correlation-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});
