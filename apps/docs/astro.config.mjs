import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import mermaid from 'astro-mermaid';
import starlightLinksValidator from 'starlight-links-validator';

export default defineConfig({
  site: 'https://dylan-tovar.github.io',
  base: '/zero-trust-guard',
  // There is no landing page: the site opens on the first page of the docs.
  redirects: {
    '/': '/zero-trust-guard/start/what-is-it/',
    '/es': '/zero-trust-guard/es/start/what-is-it/',
  },
  integrations: [
    // Must come before Starlight, so it sees the code blocks first.
    mermaid(),
    starlight({
      title: 'Zero-Trust Guard',
      description: 'A NestJS guard that checks every request: DPoP, anti-replay, rate limits and session trust scoring.',
      // English is served without a prefix, Spanish under /es/.
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        es: { label: 'Español', lang: 'es' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/dylan-tovar/zero-trust-guard' }],
      editLink: { baseUrl: 'https://github.com/dylan-tovar/zero-trust-guard/edit/main/apps/docs/' },
      // The console's palette, so the docs and the product look like one thing.
      customCss: ['./src/styles/theme.css'],
      // The console's own theme button and language switch, instead of the browser's native selects.
      components: {
        ThemeSelect: './src/components/ThemeSelect.astro',
        LanguageSelect: './src/components/LanguageSelect.astro',
      },
      // Fails the build on a broken internal link or anchor.
      plugins: [starlightLinksValidator()],
      sidebar: [
        { label: 'Start', translations: { es: 'Primeros pasos' }, items: [{ autogenerate: { directory: 'start' } }] },
        { label: 'Guides', translations: { es: 'Guías' }, items: [{ autogenerate: { directory: 'guides' } }] },
        { label: 'Concepts', translations: { es: 'Conceptos' }, items: [{ autogenerate: { directory: 'concepts' } }] },
        { label: 'Architecture', translations: { es: 'Arquitectura' }, items: [{ autogenerate: { directory: 'architecture' } }] },
        { label: 'Best practices', translations: { es: 'Buenas prácticas' }, items: [{ autogenerate: { directory: 'best-practices' } }] },
        { label: 'Reference', translations: { es: 'Referencia' }, items: [{ autogenerate: { directory: 'reference' } }] },
        { label: 'Results', translations: { es: 'Resultados' }, items: [{ autogenerate: { directory: 'results' } }] },
      ],
    }),
  ],
});
