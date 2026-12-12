import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server/engine/client', () => ({ EngineError: class EngineError extends Error {} }));

import { dictionaries } from '@/i18n';
import { OwaspTags } from './owasp-tags';

describe('the OWASP tags', () => {
  it('names each category in the reader’s language', () => {
    expect(renderToStaticMarkup(<OwaspTags categories={['A01', 'A07']} t={dictionaries.en} />)).toContain('A01 Broken Access Control');
    const es = renderToStaticMarkup(<OwaspTags categories={['A07']} t={dictionaries.es} />);
    expect(es).toContain('A07 Fallos de autenticación');
    expect(es).not.toContain('A01');
  });

  it('says what the tag is for screen readers, and renders nothing without a category', () => {
    expect(renderToStaticMarkup(<OwaspTags categories={['A01']} t={dictionaries.en} />)).toContain('OWASP Top 10 2025');
    expect(renderToStaticMarkup(<OwaspTags categories={[]} t={dictionaries.en} />)).toBe('');
  });
});
