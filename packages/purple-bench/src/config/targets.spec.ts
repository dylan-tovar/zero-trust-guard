import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { assertAllowedTarget, guardedFetch, TargetNotAllowedError } from './targets.js';

const allowed = ['http://localhost:3100'];

describe('assertAllowedTarget', () => {
  it('accepts a URL on an allowed origin', () => {
    expect(() => assertAllowedTarget('http://localhost:3100/orders/1?x=1', allowed)).not.toThrow();
  });

  it.each([
    'http://example.com/orders/1',
    'http://localhost:3000/orders/1',
    'https://localhost:3100/',
    'http://127.0.0.1:3100/',
    'http://localhost.example.com:3100/',
    'http://localhost:3100@example.com/',
    'http://user:pw@localhost:3100/',
    'file:///etc/passwd',
    'not a url',
  ])('refuses %s', (url) => {
    expect(() => assertAllowedTarget(url, allowed)).toThrow(TargetNotAllowedError);
  });
});

describe('guardedFetch', () => {
  const listen = async (handler: Parameters<typeof createServer>[1]) => {
    const server = createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    return { server, origin: `http://localhost:${(server.address() as AddressInfo).port}` };
  };

  it('sends nothing to a host that is not allowed', async () => {
    let hits = 0;
    const decoy = await listen((_, res) => {
      hits++;
      res.end();
    });
    await expect(guardedFetch(allowed)(`${decoy.origin}/`)).rejects.toThrow(TargetNotAllowedError);
    expect(hits).toBe(0);
    decoy.server.close();
  });

  it('does not follow a redirect', async () => {
    let hits = 0;
    const decoy = await listen((_, res) => {
      hits++;
      res.end();
    });
    const target = await listen((_, res) => res.writeHead(302, { location: `${decoy.origin}/` }).end());
    const response = await guardedFetch([target.origin])(`${target.origin}/`);
    expect(response.status).toBe(302);
    expect(hits).toBe(0);
    target.server.close();
    decoy.server.close();
  });
});
