import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Real Postgres and scrypt hashing: the 5 s default times out on a busy or slow runner.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
