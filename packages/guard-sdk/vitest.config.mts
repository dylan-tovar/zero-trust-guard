import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Legacy (experimental) decorators, as in tsconfig.json.
  oxc: { decorator: { legacy: true } },
  test: {
    include: ['src/**/*.spec.ts'],
    exclude: ['src/**/*.int.spec.ts'],
  },
});
