import * as esbuild from 'esbuild';
import { cp, rm } from 'node:fs/promises';

await rm(new URL('./dist/', import.meta.url), { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
for (const subset of ['cyrillic', 'latin']) {
  const font = `unbounded-${subset}-wght-normal.woff2`;
  await cp(`node_modules/@fontsource-variable/unbounded/files/${font}`, `dist/${font}`);
}
const context = await esbuild.context({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outdir: 'dist' });
await context.rebuild();

if (process.argv.includes('--serve')) {
  const host = '127.0.0.1';
  const { port } = await context.serve({ servedir: 'dist', host, port: Number(process.env.PORT || 4180) });
  console.log(`http://${host}:${port}`);
} else await context.dispose();
