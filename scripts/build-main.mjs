import * as esbuild from 'esbuild';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const htmlPath = resolve('dist/index.html');
if (!existsSync(htmlPath)) {
  console.error('Сначала соберите UI: npm run build:ui');
  process.exit(1);
}

const html = readFileSync(htmlPath, 'utf8');

await esbuild.build({
  entryPoints: ['src/plugin/main.ts'],
  bundle: true,
  outfile: 'dist/main.js',
  target: 'es2017',
  format: 'iife',
  logLevel: 'info',
  define: {
    __html__: JSON.stringify(html),
  },
});
