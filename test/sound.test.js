import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { RECIPES, SOUNDS } from '../src/sound/effects.js';
import { NOISE_RATE, NOISE_SECONDS, PCM_LIMIT } from '../src/sound/engine.js';
import { BAR, PARTS, SCENES } from '../src/sound/score.js';

const src = new URL('../src/', import.meta.url);
async function levelFiles(at) {
  const out = [];
  for (const item of await readdir(at, { withFileTypes: true })) {
    const url = new URL(item.name + (item.isDirectory() ? '/' : ''), at);
    if (item.isDirectory()) out.push(...await levelFiles(url));
    else if (item.name.endsWith('.js')) out.push(url);
  }
  return out;
}

test('every event the sim can send has a sound or is silent on purpose', async () => {
  const paths = ['sim.js', 'enemies.js', 'cards.js', 'script.js'].map(path => new URL(path, src));
  paths.push(...await levelFiles(new URL('levels/', src)));
  const events = new Set(['hover', 'confirm', 'light', 'start', 'grind', 'flash']);
  for (const path of paths) {
    const source = await readFile(path, 'utf8');
    for (const [, type] of source.matchAll(/\btype: '([a-zA-Z]+)'/g)) events.add(type);
  }
  for (const type of events) assert.ok(Object.hasOwn(SOUNDS, type), `No sound decision for ${type}`);

  const movesByEnemy = {
    blob: ['blob'], raider: ['raider'], tusker: ['tusker'], warden: ['slam', 'sweep', 'stones'],
    shade: ['shade'], shadow: ['slam', 'sweep', 'last']
  };
  const flags = [false, true];
  for (const [type, sound] of Object.entries(SOUNDS)) {
    if (sound === null) continue;
    for (const [enemyType, moves] of Object.entries(movesByEnemy)) for (const move of moves) for (const index of [0, 1, 2]) {
      for (const fire of flags) for (const hard of flags) for (const cut of flags) {
        const choice = sound.choose({ type, enemyType, move, index, fire, hard, cut, name: fire ? 'eye' : 'A', variant: index });
        const names = [choice].flat();
        // The one case silent on purpose inside a chooser: a Warden stone's strike, whose `stone` event speaks.
        if (type === 'strike' && enemyType === 'warden' && move === 'stones') { assert.deepEqual(names, []); continue; }
        assert.ok(names.length, `${type} chose no recipe`);
        for (const name of names) {
          assert.ok(typeof name === 'string' && Object.hasOwn(RECIPES, name),
            `${type} chose missing recipe ${name} for ${enemyType}/${move}`);
        }
      }
    }
  }
});

test("the score's parts share one bar and no scene is empty but silence", () => {
  for (const [name, part] of Object.entries(PARTS)) {
    const bars = part.seconds / BAR;
    assert.ok(bars > 0 && Math.abs(bars - Math.round(bars)) < 1e-9, `${name} is off the bar grid`);
    assert.ok(Number.isInteger(part.seconds * part.rate), `${name} has a fractional sample`);
  }
  for (const [name, { parts, ambience }] of Object.entries(SCENES)) {
    for (const part of Object.keys(parts)) assert.ok(Object.hasOwn(PARTS, part), `${name} uses missing part ${part}`);
    assert.equal([...Object.values(parts), ...Object.values(ambience)].some(gain => gain > 0), name !== 'silence', name);
  }
  let bytes = NOISE_SECONDS * NOISE_RATE * 4;
  for (const recipe of [...Object.values(RECIPES), ...Object.values(PARTS)]) {
    if (typeof recipe !== 'string') bytes += Math.ceil(recipe.seconds * recipe.rate) * 4;
  }
  assert.ok(bytes <= PCM_LIMIT, `${bytes} bytes of PCM exceed 8 MiB`);
});
