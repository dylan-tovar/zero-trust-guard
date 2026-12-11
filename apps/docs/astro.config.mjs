import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import mermaid from 'astro-mermaid';
import starlightLinksValidator from 'starlight-links-validator';

export default defineConfig({
  site: 'https://dylan-tovar.github.io',
  base: '/zero-trust-guard',
  integrations: [
    // Must come before Starlight, so it sees the code blocks first.
    mermaid(),
    starlight({
      title: 'Zero-Trust Guard',
      description: 'A NestJS guard that checks every request: DPoP, anti-replay, rate limits and session trust scoring.',
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/dylan-tovar/zero-trust-guard' }],
      editLink: { baseUrl: 'https://github.com/dylan-tovar/zero-trust-guard/edit/main/apps/docs/' },
      // Fails the build on a broken internal link or anchor.
      plugins: [starlightLinksValidator()],
      sidebar: [
        { label: 'Start', items: [{ autogenerate: { directory: 'start' } }] },
        { label: 'Guides', items: [{ autogenerate: { directory: 'guides' } }] },
        { label: 'Concepts', items: [{ autogenerate: { directory: 'concepts' } }] },
        { label: 'Architecture', items: [{ autogenerate: { directory: 'architecture' } }] },
        { label: 'Best practices', items: [{ autogenerate: { directory: 'best-practices' } }] },
        { label: 'Reference', items: [{ autogenerate: { directory: 'reference' } }] },
        { label: 'Results', items: [{ autogenerate: { directory: 'results' } }] },
      ],
    }),
  ],
});
