import { describe, expect, it } from 'vitest';
import config from '../next.config.ts';

async function headersOf(path: string): Promise<Record<string, string>> {
  const rules = (await config.headers?.()) ?? [];
  return Object.fromEntries(rules.filter((rule) => rule.source === path).flatMap((rule) => rule.headers.map((h) => [h.key, h.value])));
}

describe('response headers', () => {
  it('never lets a page be framed or sniffed', async () => {
    const headers = await headersOf('/:path*');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
  });

  it('sends no referrer to other sites, yet leaves same-origin posts with their real Origin', async () => {
    // "no-referrer" makes Safari and Firefox send "Origin: null" on a form post to the same site, and Next.js
    // refuses a null origin: nobody could sign in. "same-origin" leaks nothing across sites and keeps the Origin.
    expect((await headersOf('/:path*'))['Referrer-Policy']).toBe('same-origin');
  });
});
