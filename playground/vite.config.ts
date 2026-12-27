import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Alias to source so editing the parser hot-reloads the playground: no build step.
const src = (p: string) => fileURLToPath(new URL(`../packages/${p}/src/index.ts`, import.meta.url));
const page = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  // Relative asset paths, so the build works from any sub-path (GitHub Pages).
  base: './',
  resolve: {
    alias: {
      '@mocode/parser': src('mocode-parser'),
      '@mocode/render': src('mocode-render'),
      '@mocode/share': src('mocode-share'),
      '@mocode/export': src('mocode-export'),
      '@mocode/edit': src('mocode-edit'),
      '@mocode/embed': src('mocode-embed')
    }
  },
  build: {
    target: 'es2022',
    rollupOptions: { input: { main: page('index.html'), embed: page('embed.html') } }
  }
});
