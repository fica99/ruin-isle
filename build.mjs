import * as esbuild from 'esbuild';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';

// `--lab` adds the controls of tools/play.py and builds next to the game, never into it: dist/ stays what a player gets.
const lab = process.argv.includes('--lab'), dist = lab ? 'dist-lab' : 'dist';
const root = new URL('./', import.meta.url), path = name => new URL(name, root);
await rm(path(`${dist}/`), { recursive: true, force: true });
await mkdir(path(`${dist}/`), { recursive: true });
await cp(path('public/'), path(`${dist}/`), { recursive: true });
for (const [pack, font] of [
  ['@fontsource/almendra', 'almendra-latin-700-normal.woff2'],
  ['@fontsource/alegreya-sans', 'alegreya-sans-latin-500-normal.woff2'],
  ['@fontsource/alegreya-sans', 'alegreya-sans-latin-700-normal.woff2']
]) await cp(path(`node_modules/${pack}/files/${font}`), path(`${dist}/${font}`));
// Fonts and three.js may be shared only together with their licence texts.
await mkdir(path(`${dist}/licenses/`));
for (const [pack, file] of [['three', 'three.txt'], ['@fontsource/almendra', 'almendra.txt'], ['@fontsource/alegreya-sans', 'alegreya-sans.txt']]) await cp(path(`node_modules/${pack}/LICENSE`), path(`${dist}/licenses/${file}`));
await cp(path('CREDITS.md'), path(`${dist}/licenses/credits.txt`));
const options = {
  absWorkingDir: new URL('.', root).pathname.replace(/^\/(\w:)/, '$1'), bundle: true, minify: true, format: 'esm', target: 'es2022',
  outdir: dist, define: { LAB: String(lab) }
};
await esbuild.build({ ...options, entryPoints: ['src/main.js'] });
// Files of their own that main.js asks for by name, so a normal visit neither waits for them nor loads them.
const entries = ['speed.js'];
if (lab) {
  const files = await readdir(path('src/lab/'));
  entries.push(...['control.js', 'bots.js'].filter(file => files.includes(file)));
}
await esbuild.build({ ...options, entryPoints: entries.map(file => `src/lab/${file}`) });
