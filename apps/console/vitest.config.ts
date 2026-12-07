import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', 'src/**/*.spec.tsx'],
    // `server-only` throws outside a Next server bundle; tests run on the server side by definition.
    alias: { 'server-only': new URL('./test/support/server-only.ts', import.meta.url).pathname },
  },
});
