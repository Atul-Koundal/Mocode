import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(`./packages/${p}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@mocode/parser': src('mocode-parser'),
      '@mocode/render': src('mocode-render'),
      '@mocode/share': src('mocode-share'),
      '@mocode/export': src('mocode-export'),
      '@mocode/edit': src('mocode-edit')
    }
  },
  test: {
    globals: true,
    include: ['packages/*/tests/**/*.test.ts'],
    coverage: { provider: 'v8', include: ['packages/*/src/**/*.ts'] }
  }
});
