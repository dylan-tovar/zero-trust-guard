import { defineConfig } from 'vitest/config';

// Integration tests need the compose Redis and Postgres (`pnpm up`).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.int-spec.ts'],
    // Each file creates its own database and key prefix, so files may run in parallel.
    testTimeout: 20_000,
  },
});
