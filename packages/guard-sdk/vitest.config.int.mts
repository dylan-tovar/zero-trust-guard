import { defineConfig } from 'vitest/config';

// Integration tests need a real Redis (`docker compose up -d redis`).
export default defineConfig({
  // Legacy (experimental) decorators, as in tsconfig.json.
  oxc: { decorator: { legacy: true } },
  test: {
    include: ['src/**/*.int.spec.ts'],
    fileParallelism: false,
  },
});
