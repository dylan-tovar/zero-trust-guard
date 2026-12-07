import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) && !name.includes('.spec.') ? [path] : [];
  });
}

describe('source rules that keep attacker data inert', () => {
  const sources = files(join(import.meta.dirname, '..', 'src')).map((path) => [path, readFileSync(path, 'utf8')] as const);

  it('never renders raw HTML', () => {
    const offenders = sources.filter(([, text]) => /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML/.test(text)).map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('keeps the engine key inside server-only code', () => {
    const readers = sources.filter(([, text]) => text.includes('CONSOLE_KEY')).map(([path]) => path.split('/src/')[1]);
    // The environment definition, the engine client that sends it, and their tests.
    expect(readers.sort()).toEqual(['server/engine/client.ts', 'server/env.ts']);
    for (const [path, text] of sources) {
      if (path.includes('/src/server/engine/')) expect(text, path).toMatch(/import 'server-only'|from '\.\/types/);
    }
    expect(sources.find(([p]) => p.endsWith('server/engine/client.ts'))![1]).toContain("import 'server-only'");
  });

  it('marks every client component without importing server code into it', () => {
    for (const [path, text] of sources) {
      if (!text.startsWith("'use client'")) continue;
      expect(text, path).not.toMatch(/@\/server\/|server-only/);
    }
  });
});
