import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'ztg-test-console-key-0123456789abcdef';

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  body: unknown;
}

describe('engine client', () => {
  let server: Server;
  let seen: Seen[];
  let respond: (req: IncomingMessage) => { status: number; body: unknown; delayMs?: number };
  let engine: typeof import('./client.ts').engine;
  let EngineError: typeof import('./client.ts').EngineError;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined });
        const { status, body, delayMs } = respond(req);
        setTimeout(() => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(body));
        }, delayMs ?? 0);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    vi.stubEnv('DATABASE_URL', 'postgresql://x:y@localhost:5432/z');
    vi.stubEnv('ENGINE_URL', `http://127.0.0.1:${port}`);
    vi.stubEnv('CONSOLE_KEY', KEY);
    ({ engine, EngineError } = await import('./client.ts'));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    server.close();
  });
  beforeEach(() => {
    seen = [];
    respond = () => ({ status: 200, body: { items: [] } });
  });

  it('sends the console key on every call, and only filters that have a value', async () => {
    await engine.incidents({ ip: '10.0.0.1', sid: undefined, action: 'block_ip', limit: 20 });
    expect(seen[0]).toMatchObject({ method: 'GET', auth: `Bearer ${KEY}` });
    expect(seen[0]!.url).toBe('/internal/incidents?ip=10.0.0.1&action=block_ip&limit=20');
  });

  it('puts the operator and reason in the body of a write, and escapes what goes in the path', async () => {
    respond = () => ({ status: 200, body: { released: true } });
    await engine.unblock({ kind: 'ip', value: '2001:db8::1' }, { operator: 'ana', reason: 'false positive' });
    expect(seen[0]!.url).toBe('/internal/blocks/ip/2001%3Adb8%3A%3A1');
    expect(seen[0]).toMatchObject({ method: 'DELETE', body: { operator: 'ana', reason: 'false positive' } });
    await engine.unblock({ kind: 'session', value: '../../audit' }, { operator: 'ana', reason: 'x' });
    expect(seen[1]!.url).toBe('/internal/blocks/session/..%2F..%2Faudit');
  });

  it('refuses a dot segment in a path instead of letting the URL collapse it into another route', async () => {
    for (const value of ['.', '..']) {
      await expect(async () => engine.disallow(value, { operator: 'ana', reason: 'x' })).rejects.toMatchObject({ kind: 'invalid' });
      await expect(async () => engine.unblock({ kind: 'ip', value }, { operator: 'ana', reason: 'x' })).rejects.toMatchObject({ kind: 'invalid' });
    }
    expect(seen).toEqual([]);
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [404, 'not_found'],
    [409, 'conflict'],
    [400, 'invalid'],
    [500, 'unavailable'],
    [502, 'unavailable'],
  ])('maps a %i answer to %s', async (status, kind) => {
    respond = () => ({ status, body: { message: 'nope' } });
    await expect(engine.blocks()).rejects.toMatchObject({ kind, status });
  });

  it('keeps the problems of an invalid policy and the active version of a stale one', async () => {
    respond = () => ({ status: 400, body: { error: 'invalid_policy', problems: ['rules.replay.points must be an integer', 7] } });
    await expect(engine.publishPolicy({} as never, 3, { operator: 'ana', reason: 'x' })).rejects.toMatchObject({ kind: 'invalid', problems: ['rules.replay.points must be an integer'] });
    respond = () => ({ status: 409, body: { error: 'stale_policy', activeVersion: 5 } });
    await expect(engine.publishPolicy({} as never, 3, { operator: 'ana', reason: 'x' })).rejects.toMatchObject({ kind: 'conflict', activeVersion: 5 });
  });

  it('never repeats the key, the engine’s long text or markup in an error message', async () => {
    respond = () => ({ status: 409, body: { message: `Bearer ${KEY} <script>alert(1)</script>` } });
    const error = (await engine.blocks().catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(EngineError);
    expect(error.message).not.toContain(KEY);
    expect(error.message).not.toContain('<script>');
    respond = () => ({ status: 409, body: { message: 'x'.repeat(5000) } });
    expect(((await engine.blocks().catch((e: unknown) => e)) as Error).message.length).toBeLessThan(200);
  });

  it('passes on the engine’s short plain explanation of a refused change', async () => {
    respond = () => ({ status: 409, body: { message: 'already blocked' } });
    await expect(engine.block({ kind: 'ip', value: '10.0.0.1' }, { operator: 'ana', reason: 'x' })).rejects.toThrow(/already blocked/);
  });

  it('reports an engine that is down or answers garbage as unavailable, without the network error text', async () => {
    server.close();
    const error = (await engine.blocks().catch((e: unknown) => e)) as InstanceType<typeof EngineError>;
    expect(error).toMatchObject({ kind: 'unavailable', status: 0 });
    expect(error.message).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
  });
});
