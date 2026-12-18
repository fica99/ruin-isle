import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY, RESUME_KEY, readSave, writeSave, commitSave, readResume, writeResume } from '../src/app/save.js';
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
  const empty = { seen: false, checkpoint: null };
  assert.deepEqual(readSave(storage), empty);
  storage.setItem('ruin-isle.save-n', '7');                                  // an earlier build's write counter
  assert.equal(writeSave(storage, { seen: true, checkpoint: saved }), true);
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: saved });
  assert.deepEqual(JSON.parse(storage.getItem(SAVE_KEY)), { v: 1, ftue: 'seen', checkpoint: saved });
  assert.equal(storage.getItem('ruin-isle.save-n'), null, 'the old counter key stays');
  assert.equal(writeSave(storage, { seen: true, checkpoint: null }), true);
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null });

  storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: 'seen', checkpoint: { ...saved, seed: -1 } }));
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null });
  const temple = checkpoint(createRun({ level: 'temple' }));
  for (const raw of ['not JSON', '{"v":2,"ftue":"seen"}', '[]', '{"other":1}', '{"v":1,"ftue":true}', '{"v":1,"ftue":"seen","other":1}',
    '{"v":1,"n":1}', JSON.stringify({ v: 1, checkpoint: temple }), 'x'.repeat(70 * 1024)]) {
    storage.setItem(SAVE_KEY, raw);
    assert.deepEqual(readSave(storage), empty);
  }
  storage.removeItem(SAVE_KEY);
  storage.setItem('ruin-isle.visited', 'yes');
  assert.deepEqual(readSave(storage), { seen: true, checkpoint: null });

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

test('after every step Continue and a reload give what this page last saved, whatever storage does', () => {
  const puzzle = checkpoint(createRun({ level: 'meadow', step: 'puzzle', seed: 7 }));
  const court = checkpoint(createRun({ level: 'meadow', step: 'court', seed: 7 }));
  const grass = checkpoint(createRun({ level: 'meadow', step: 'grass', seed: 3 }));
  const old = checkpoint(createRun({ level: 'meadow', step: 'warden', seed: 1 }));
  const kinds = {
    ok: () => memory(),
    blocked: () => ({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} }),
    // Reads what was there before, takes no write.
    full: () => { const s = memory(); s.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: 'seen', checkpoint: old })); s.setItem = () => { throw new Error('quota'); }; return s; },
    // Refuses the first two writes, then takes them.
    recovers: () => { const s = memory(), set = s.setItem; let refused = 2; s.setItem = (k, v) => { if (refused-- > 0) throw new Error('quota'); set(k, v); }; return s; }
  };
  // Each step: what the page does, and the checkpoint Continue gives afterwards.
  const steps = [
    ['checkpoint', { checkpoint: puzzle }, puzzle],
    ['checkpoint', { checkpoint: court }, court],
    ['New Game', { checkpoint: null }, null],
    ['skip', { seen: true }, null],
    ['checkpoint', { checkpoint: grass }, grass],
    ['win', { checkpoint: null }, null],
    ['Continue', null, null],
    ['reload', 'reload', null]
  ];
  for (const [kind, make] of Object.entries(kinds)) {
    const storage = make();
    let page = readSave(storage), stored = readSave(storage);
    for (const [name, effect, want] of steps) {
      const label = `${kind}, after ${name}`;
      if (effect === 'reload') {
        // A new page reads storage: it gives the last save storage took, and never one the page had replaced.
        page = readSave(storage);
        assert.deepEqual(page, stored, label);
        continue;
      }
      if (effect) {
        page = commitSave(storage, page, effect);
        if (!page.pending) stored = { seen: page.seen, checkpoint: page.checkpoint };
      }
      assert.deepEqual(page.checkpoint, want, label);
      // A reload at this moment would give the last save storage took.
      assert.deepEqual(readSave(storage), kind === 'blocked' ? { seen: false, checkpoint: null } : stored, `${label}: reload`);
    }
    // Storage that works in the end holds this page's last word.
    if (kind === 'ok' || kind === 'recovers') assert.deepEqual(readSave(storage), { seen: true, checkpoint: null }, `${kind}: stored`);
  }
  // A refused New Game, then storage works again for the prologue's 'seen' only: the clear goes along, seen stays.
  const once = memory(), put = once.setItem;
  once.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: 'seen', checkpoint: old }));
  let refused = 1;
  once.setItem = (k, v) => { if (refused-- > 0) throw new Error('quota'); put(k, v); };
  let mine = readSave(once);
  mine = commitSave(once, mine, { checkpoint: null });
  assert.equal(mine.pending, true);
  mine = commitSave(once, mine, { seen: true });
  assert.deepEqual(readSave(once), { seen: true, checkpoint: null });
  assert.equal(commitSave(once, mine, { seen: false }).seen, true, 'a write lowered seen');
  // The exact case of closing read 3: storage that reads but refuses writes, a New Game, then the prologue's 'seen'.
  const full = kinds.full();
  let page = readSave(full);
  page = commitSave(full, page, { checkpoint: null });
  page = commitSave(full, page, { seen: true });
  assert.equal(page.checkpoint, null, 'a refused seen write brought back the checkpoint New Game cleared');
});
