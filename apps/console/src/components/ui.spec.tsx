import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server/engine/client', () => ({ EngineError: class EngineError extends Error {} }));

import { Badge, Untrusted } from './ui';

const HOSTILE = '"><script>alert(1)</script><img src=x onerror=alert(2)>';

describe('showing text from outside', () => {
  it('escapes markup instead of rendering it', () => {
    const html = renderToStaticMarkup(<Untrusted>{HOSTILE}</Untrusted>);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('cuts very long text, keeping the whole line from taking over the screen', () => {
    const html = renderToStaticMarkup(<Untrusted max={20}>{'a'.repeat(5000)}</Untrusted>);
    expect(html.length).toBeLessThan(600);
    expect(html).toContain('…');
  });

  it('is monospace and wraps anywhere, so it never passes for the console’s own words', () => {
    const html = renderToStaticMarkup(<Untrusted>x</Untrusted>);
    expect(html.startsWith('<code')).toBe(true);
    expect(html).toContain('font-mono');
    expect(html).toContain('break-all');
  });

  it('escapes badge text too', () => {
    expect(renderToStaticMarkup(<Badge>{HOSTILE}</Badge>)).not.toContain('<script>');
  });
});
