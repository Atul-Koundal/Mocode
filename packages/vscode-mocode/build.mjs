// Bundles the extension and the (dependency-free) parser into one CommonJS file.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

await build({
  entryPoints: ['src/extension.ts'],
  outfile: 'out/extension.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  alias: { '@mocode/parser': fileURLToPath(new URL('../mocode-parser/src/index.ts', import.meta.url)) },
  sourcemap: true,
  logLevel: 'info'
});
