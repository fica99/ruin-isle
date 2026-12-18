import assert from 'node:assert/strict';
import test from 'node:test';
import { SAVE_KEY, RESUME_KEY, readSave, writeSave, commitSave, readResume, writeResume, COUNT_KEY } from '../src/app/save.js';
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
  let own = commitSave(storage, readSave(storage), { checkpoint: saved }, { inRun: true });
  assert.equal(own.outdated, false);
  own = commitSave(storage, own.memory, { checkpoint: later }, { inRun: true });
  assert.equal(own.outdated, false);
  assert.deepEqual(readSave(storage).checkpoint, later);
  // Another tab saved meanwhile: this run becomes outdated and adopts theirs; from then on its checkpoints, also
  // the clearing one of a win, write nothing and raise no counter.
  // (Another tab further on: its checkpoint stays; one behind ours is replaced by ours.)
  const end = checkpoint(createRun({ level: 'meadow', step: 'end' }));
  writeSave(storage, { checkpoint: end }, own.memory.n);
  own = commitSave(storage, own.memory, { checkpoint: later }, { inRun: true });
  assert.equal(own.outdated, true);
  assert.deepEqual(own.memory.checkpoint, end);
  const count = storage.getItem(COUNT_KEY);
  own = commitSave(storage, own.memory, { checkpoint: null }, { outdated: true, inRun: true });
  assert.equal(storage.getItem(COUNT_KEY), count);
  assert.deepEqual(readSave(storage).checkpoint, end);
  writeSave(storage, { checkpoint: saved }, readSave(storage).n);
  own = commitSave(storage, { ...own.memory, n: 0 }, { checkpoint: later }, { inRun: true });
  assert.equal(own.outdated, false);
  assert.deepEqual(readSave(storage).checkpoint, later);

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

  // 3. Storage that reads but refuses writes (full): a confirmed New Game clears the checkpoint in the page, and the
  // prologue's 'seen' write that storage also refuses must not bring the old checkpoint back.
  const full = memory();
  writeSave(full, { seen: true, checkpoint: puzzle });
  const set = full.setItem;
  full.setItem = () => { throw new Error('quota'); };
  let page = readSave(full);
  ({ memory: page } = commitSave(full, page, { checkpoint: null, newGame: true }, { outdated: false, inRun: false }));
  assert.equal(page.checkpoint, null);
  ({ memory: page } = commitSave(full, page, { seen: true }, { outdated: false, inRun: false }));
  assert.equal(page.checkpoint, null, 'a refused seen write brought back the checkpoint New Game cleared');
  full.setItem = set;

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

test('after every step Continue restores this tab\'s newest intent, whatever storage does', () => {
  const puzzle = checkpoint(createRun({ level: 'meadow', step: 'puzzle', seed: 7 }));
  const court = checkpoint(createRun({ level: 'meadow', step: 'court', seed: 7 }));
  const grass = checkpoint(createRun({ level: 'meadow', step: 'grass', seed: 3 }));
  const stale = checkpoint(createRun({ level: 'meadow', step: 'grass', seed: 1 }));
  const kinds = {
    ok: () => memory(),
    blocked: () => ({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} }),
    full: () => { const s = memory(); s.setItem = () => { throw new Error('quota'); }; return s; },
    // Refuses the first four writes (both tabs' first two steps), then takes them.
    recovers: () => { const s = memory(), set = s.setItem; let refused = 4; s.setItem = (k, v) => { if (refused-- > 0) throw new Error('quota'); set(k, v); }; return s; }
  };
  // Each step: what this tab does, whether a run is going on, and the checkpoint Continue must give afterwards.
  const steps = [
    ['checkpoint', { checkpoint: puzzle }, true, puzzle],
    ['checkpoint', { checkpoint: court }, true, court],
    ['New Game', { checkpoint: null, newGame: true }, false, null],
    ['skip', { seen: true }, false, null],
    ['checkpoint', { checkpoint: grass }, true, grass],
    ['win', { checkpoint: null }, false, null],
    ['Continue', null, false, null]
  ];
  for (const [kind, make] of Object.entries(kinds)) {
    for (const second of [false, true]) {
      const storage = make();
      let mine = readSave(storage), outdated = false;
      // The older tab loaded the save before this one played, and keeps trying to save its old progress.
      let other = readSave(storage), behind = false;
      for (const [name, effect, inRun, want] of steps) {
        if (effect) ({ memory: mine, outdated } = commitSave(storage, mine, effect, { outdated, inRun }));
        if (second) ({ memory: other, outdated: behind } = commitSave(storage, other, { checkpoint: stale }, { outdated: behind, inRun: true }));
        const label = `${kind}, ${second ? 'an older second tab' : 'one tab'}, after ${name}`;
        assert.deepEqual(mine.checkpoint ?? null, want, label);
        // With one tab and working storage, storage holds that intent too.
        if (kind === 'ok' && !second) assert.deepEqual(readSave(storage).checkpoint ?? null, want, `${label}: storage`);
      }
    }
  }
});
