import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY, RESUME_KEY, readSave, writeSave, storeSave, commitSave, readResume, writeResume, COUNT_KEY } from '../src/app/save.js';
import { SETTINGS_KEY, DEFAULTS, readSettings, writeSettings, clean } from '../src/app/settings.js';
import { checkpoint, createRun } from '../src/sim.js';

function memory() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

test('the save round-trips and broken values count as none', () => {
  const storage = memory(), saved = checkpoint(createRun({ level: 'meadow', step: 'court' }));
  const empty = { seen: false, checkpoint: null, n: 0 };
  assert.deepEqual(readSave(storage), empty);
  assert.equal(writeSave(storage, { seen: true }), true);
  const old = readSave(storage);
  assert.equal(writeSave(storage, { checkpoint: saved }, old.n), true);
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: saved, n: 2 });
  assert.deepEqual(JSON.parse(storage.getItem(SAVE_KEY)), { v: 1, ftue: 'seen', checkpoint: saved });
  assert.equal(storage.getItem(COUNT_KEY), '2');
  assert.equal(writeSave(storage, { checkpoint: null }, old.n), false);
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: saved, n: 2 });
  assert.equal(writeSave(storage, { checkpoint: null }, readSave(storage).n), true);
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null, n: 3 });

  storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: 'seen', checkpoint: { ...saved, seed: -1 } }));
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null, n: 3 });
  storage.removeItem(COUNT_KEY);
  const temple = checkpoint(createRun({ level: 'temple' }));
  for (const raw of ['not JSON', '{"v":2,"ftue":"seen"}', '[]', '{"other":1}', '{"v":1,"ftue":true}', '{"v":1,"ftue":"seen","other":1}',
    '{"v":1,"n":-1}', '{"v":1,"n":1.5}', '{"v":1,"n":"2"}', JSON.stringify({ v: 1, checkpoint: temple }), 'x'.repeat(70 * 1024)]) {
    storage.setItem(SAVE_KEY, raw);
    assert.deepEqual(readSave(storage), empty);
  }
  storage.removeItem(SAVE_KEY);
  storage.setItem('ruin-isle.visited', 'yes');
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null, n: 0 });
  assert.equal(writeSave(storage, { checkpoint: saved }), true);
  assert.equal(storage.getItem('ruin-isle.visited'), 'yes');
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: saved, n: 1 });

  // A run saves every checkpoint: its own writes never make it outdated.
  const later = checkpoint(createRun({ level: 'meadow', step: 'warden' }));
  let known = readSave(storage), step = storeSave(storage, { checkpoint: saved }, known);
  assert.equal(step.written, true);
  assert.equal(step.outdated, false);
  step = storeSave(storage, { checkpoint: later }, (known = step.latest));
  assert.equal(step.written, true);
  assert.equal(step.outdated, false);
  assert.deepEqual(readSave(storage).checkpoint, later);
  // Another tab saved meanwhile: the refused write makes this run outdated, and from then on its checkpoints, also
  // the clearing one of a win, write nothing and raise no counter.
  writeSave(storage, { checkpoint: saved }, step.latest.n);
  step = storeSave(storage, { checkpoint: later }, step.latest);
  assert.equal(step.written, false);
  assert.equal(step.outdated, true);
  const count = storage.getItem(COUNT_KEY);
  step = storeSave(storage, { checkpoint: null }, step.latest, true);
  assert.equal(step.written, false);
  assert.equal(storage.getItem(COUNT_KEY), count);
  assert.deepEqual(readSave(storage).checkpoint, saved);

  // The page's own memory of the save, through commitSave (what main.js keeps), in the closing read's scenarios.
  // 1. An outdated tab that wins keeps the newer checkpoint another tab saved; Continue gets that one.
  const tabs = memory();
  const puzzle = checkpoint(createRun({ level: 'meadow', step: 'puzzle', seed: 7 }));
  let mine = readSave(tabs), outdatedRun = false;
  ({ memory: mine, outdated: outdatedRun } = commitSave(tabs, mine, { checkpoint: puzzle }, { outdated: outdatedRun, inRun: true }));
  assert.deepEqual(mine.checkpoint, puzzle);
  writeSave(tabs, { checkpoint: later }, mine.n);                      // the other tab: the Warden
  ({ memory: mine, outdated: outdatedRun } = commitSave(tabs, mine, { checkpoint: puzzle }, { outdated: outdatedRun, inRun: true }));
  assert.equal(outdatedRun, true);
  assert.deepEqual(mine.checkpoint, later);
  ({ memory: mine, outdated: outdatedRun } = commitSave(tabs, mine, { checkpoint: puzzle }, { outdated: outdatedRun, inRun: true }));
  assert.equal(outdatedRun, true);
  assert.deepEqual(readSave(tabs).checkpoint, later, 'a later checkpoint of the outdated run replaced the newer one');
  ({ memory: mine, outdated: outdatedRun } = commitSave(tabs, mine, { checkpoint: null }, { outdated: outdatedRun, inRun: false }));
  assert.deepEqual(mine.checkpoint, later, 'the win of an outdated run dropped the newer checkpoint');
  assert.deepEqual(readSave(tabs).checkpoint, later);
  assert.equal(outdatedRun, false);
  // A confirmed New Game clears even a revision another tab wrote a moment before; an unchanged write is no revision.
  writeSave(tabs, { checkpoint: puzzle }, readSave(tabs).n);
  ({ memory: mine } = commitSave(tabs, mine, { checkpoint: null, newGame: true }, { outdated: false, inRun: false }));
  assert.equal(readSave(tabs).checkpoint, null);
  ({ memory: mine } = commitSave(tabs, mine, { seen: true }, { outdated: false, inRun: false }));
  const n = readSave(tabs).n;
  commitSave(tabs, mine, { seen: true }, { outdated: false, inRun: false });
  assert.equal(readSave(tabs).n, n, 'an unchanged write raised the counter');
  // 2. Storage blocked or full: the checkpoint stays in memory for the page's life.
  const shut = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  let kept = commitSave(shut, { seen: true, checkpoint: null, n: 0 }, { checkpoint: puzzle }, { outdated: false, inRun: true });
  assert.deepEqual(kept.memory.checkpoint, puzzle);
  kept = commitSave(null, kept.memory, { checkpoint: later }, { outdated: false, inRun: true });
  assert.deepEqual(kept.memory.checkpoint, later);
  // Storage that recovers takes the 'seen' that was kept only in memory with the next write.
  const back = memory();
  kept = commitSave(back, { seen: true, checkpoint: null, n: 0 }, { checkpoint: puzzle }, { outdated: false, inRun: true });
  assert.equal(readSave(back).seen, true);

  for (const level of ['meadow', 'temple', 'shore', null]) {
    writeResume(storage, level);
    assert.equal(readResume(storage), level);
  }
  storage.setItem(RESUME_KEY, 'bad');
  assert.equal(readResume(storage), null);

  assert.deepEqual(clean({ music: '0', effects: 0, camera: 2.1, shake: NaN, picture: 'sharp', extra: 1 }),
    { ...DEFAULTS, effects: 0, picture: 'sharp' });
  assert.deepEqual(clean(null), DEFAULTS);
  storage.setItem('ruin-isle.sound', 'off');
  assert.deepEqual(readSettings(storage), { ...DEFAULTS, music: 0, effects: 0 });
  const settings = { music: .4, effects: .6, camera: 1.5, shake: .2, picture: 'smooth' };
  assert.equal(writeSettings(storage, settings), true);
  assert.deepEqual(readSettings(storage), settings);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), settings);
  storage.setItem(SETTINGS_KEY, 'bad JSON');
  assert.deepEqual(readSettings(storage), DEFAULTS);

  const blocked = () => { throw new Error('storage blocked'); };
  for (const unavailable of [null, undefined, { getItem: blocked, setItem: blocked, removeItem: blocked }]) {
    assert.deepEqual(readSave(unavailable), empty);
    assert.equal(writeSave(unavailable, { seen: true }), false);
    assert.equal(readResume(unavailable), null);
    assert.doesNotThrow(() => writeResume(unavailable, 'temple'));
    assert.doesNotThrow(() => writeResume(unavailable, null));
    assert.deepEqual(readSettings(unavailable), DEFAULTS);
    assert.equal(writeSettings(unavailable, settings), false);
  }
});
