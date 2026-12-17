import * as esbuild from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const path = name => new URL(name, root);
await mkdir(path('dist/'), { recursive: true });
await cp(path('public/'), path('dist/'), { recursive: true });
for (const [pack, font] of [
  ['@fontsource/bagel-fat-one', 'bagel-fat-one-latin-400-normal.woff2'],
  ['@fontsource-variable/grandstander', 'grandstander-latin-wght-normal.woff2']
]) await cp(path(`node_modules/${pack}/files/${font}`), path(`dist/${font}`));

const context = await esbuild.context({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', outdir: 'dist'
});
try {
  await context.rebuild();
  if (process.argv.includes('--serve')) {
    const host = '127.0.0.1';
    const { port } = await context.serve({ host, port: Number(process.env.PORT || 4190), servedir: 'dist' });
    console.log(`http://${host}:${port}`);
  } else await context.dispose();
} catch (error) {
  await context.dispose();
  throw error;
}
