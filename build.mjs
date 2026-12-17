import * as esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const root = new URL('./', import.meta.url), path = name => new URL(name, root);
await rm(path('dist/'), { recursive: true, force: true });
await mkdir(path('dist/'), { recursive: true });
await cp(path('public/'), path('dist/'), { recursive: true });
for (const [pack, font] of [
  ['@fontsource/almendra', 'almendra-latin-700-normal.woff2'],
  ['@fontsource/alegreya-sans', 'alegreya-sans-latin-500-normal.woff2'],
  ['@fontsource/alegreya-sans', 'alegreya-sans-latin-700-normal.woff2']
]) await cp(path(`node_modules/${pack}/files/${font}`), path(`dist/${font}`));
await esbuild.build({ absWorkingDir: new URL('.', root).pathname.replace(/^\/(\w:)/, '$1'), entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outdir: 'dist' });
