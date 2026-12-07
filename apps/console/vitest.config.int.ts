import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.int-spec.ts'],
    alias: { 'server-only': new URL('./test/support/server-only.ts', import.meta.url).pathname },
    // Each file creates its own database; they run one after another to keep the connection count low.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
