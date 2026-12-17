// Tests and builds the earlier games and puts them next to the main one: dist/demos/<name>/.
// Run it after `npm run build`, which empties dist/.
import { execSync } from 'node:child_process';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = new URL('./', import.meta.url);
for (const entry of await readdir(here, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const game = new URL(`${entry.name}/`, here), out = new URL(`../dist/demos/${entry.name}/`, here);
  for (const command of ['npm ci', 'npm test', 'npm run build']) execSync(command, { cwd: fileURLToPath(game), stdio: 'inherit' });
  await rm(out, { recursive: true, force: true });
  await cp(new URL('dist/', game), out, { recursive: true });
  // Fonts and three.js may be shared only together with their licence texts.
  await mkdir(new URL('licenses/', out));
  await cp(new URL('node_modules/three/LICENSE', game), new URL('licenses/three.txt', out));
  for (const scope of ['@fontsource', '@fontsource-variable']) {
    const fonts = new URL(`node_modules/${scope}/`, game);
    for (const font of await readdir(fonts).catch(() => [])) await cp(new URL(`${font}/LICENSE`, fonts), new URL(`licenses/${font}.txt`, out));
  }
}
