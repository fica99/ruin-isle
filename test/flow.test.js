import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlow, next, screenOf, playable, inTemple } from '../src/app/flow.js';
import { checkpoint, createRun } from '../src/sim.js';
import { sandAt } from '../src/view/stages/meadow/land.js';

const saved = checkpoint(createRun({ level: 'meadow', step: 'court' }));
const make = (options = {}) => createFlow({ seen: false, checkpoint: null, resume: null, at: null, ...options });

function drive(flow) {
  return {
    get flow() { return flow; },
    send(type, fields = {}) {
      const before = JSON.stringify(flow);
      const result = next(flow, { type, ...fields });
      assert.equal(JSON.stringify(flow), before);
      flow = result.flow;
      return result.effects;
    }
  };
}

function boot(options) {
  const game = drive(make(options));
  game.send('boot');
  game.send('loaded');
  return game;
}

test('first launch goes from the prologue through the water and the shore to the meadow', () => {
  const game = drive(make());
  assert.equal(game.flow.state, 'loading');
  assert.equal(screenOf(game.flow), 'loading');
  assert.deepEqual(game.send('boot'), [{ type: 'load', stage: 'temple' }]);
  assert.deepEqual(game.send('loaded'), [{ type: 'start', level: 'temple' }, { type: 'resume', level: 'temple' }]);
  assert.equal(game.flow.state, 'prologue');
  assert.equal(playable(game.flow), true);
  assert.equal(inTemple(game.flow), true);
  assert.equal(screenOf(game.flow), null);
  assert.deepEqual(game.send('checkpoint', { value: saved }), []);
  assert.deepEqual(game.send('won', { level: 'temple' }), [
    { type: 'save', seen: true }, { type: 'resume', level: 'shore' }, { type: 'veil', on: true }, { type: 'load', stage: 'meadow' }
  ]);
  assert.equal(game.flow.state, 'water');
  assert.equal(game.flow.seen, true);
  assert.equal(game.flow.after, 'shore');
  assert.deepEqual(game.send('water-long'), []);
  assert.equal(game.flow.state, 'water');
  assert.equal(game.flow.water.long, true);
  assert.deepEqual(game.send('loaded'), [
    { type: 'veil', on: false }, { type: 'start', level: 'meadow', from: 'shore' }, { type: 'scene', name: 'shore' }
  ]);
  assert.equal(game.flow.state, 'shore');
  assert.deepEqual(game.send('shore-done'), [{ type: 'resume', level: null }, { type: 'focus', state: 'menu' }]);
  assert.equal(game.flow.state, 'menu');
  assert.deepEqual(game.send('menu', { choice: 'continue' }), [
    { type: 'start', level: 'meadow', from: 'shore', keep: true }, { type: 'resume', level: 'meadow' }
  ]);
  assert.equal(game.flow.state, 'playing');
  assert.deepEqual(game.send('checkpoint', { value: saved }), [{ type: 'save', checkpoint: saved }]);
  assert.equal(game.flow.checkpoint, true);
  assert.deepEqual(game.send('offer'), [{ type: 'focus', state: 'choosing' }]);
  assert.deepEqual(game.send('checkpoint', { value: saved }), [{ type: 'save', checkpoint: saved }]);
  game.send('chosen');
  assert.deepEqual(game.send('won', { level: 'meadow' }), [
    { type: 'save', checkpoint: null }, { type: 'resume', level: null }, { type: 'focus', state: 'result' }
  ]);
  assert.equal(game.flow.checkpoint, false);
  assert.deepEqual(game.send('again'), [{ type: 'start', level: 'meadow', from: 'shore' }, { type: 'resume', level: 'meadow' }]);
  // The speed page starts its parts by lab-start: in the loaded place at once, in another one after loading it.
  const bench = boot({ seen: false });
  assert.deepEqual(bench.send('lab-start', { part: { level: 'temple', step: 'fight', seed: 7 } }), [{ type: 'start', level: 'temple', step: 'fight', seed: 7 }]);
  assert.equal(bench.flow.state, 'prologue');
  assert.deepEqual(bench.send('lab-start', { part: { level: 'meadow', from: 'shore', seed: 7 } }), [{ type: 'load', stage: 'meadow' }]);
  assert.equal(bench.flow.state, 'loading');
  assert.deepEqual(bench.send('loaded'), [{ type: 'start', level: 'meadow', step: undefined, from: 'shore', seed: 7 }]);
  assert.equal(bench.flow.state, 'playing');
  // The shore's footsteps: sand in the cove, grass on the high ground above it (7.8 m up at -5.4, 91).
  assert.equal(sandAt(-11.5, 106.5), true);
  assert.equal(sandAt(-5.4, 91), false);
});

test('second launch opens the menu and continue restores the checkpoint', () => {
  const game = drive(make({ seen: true, checkpoint: saved }));
  assert.deepEqual(game.send('boot'), [{ type: 'load', stage: 'meadow' }]);
  assert.deepEqual(game.send('loaded'), [
    { type: 'start', level: 'meadow', from: 'shore' }, { type: 'focus', state: 'menu' }
  ]);
  assert.deepEqual(game.send('menu', { choice: 'continue' }), [
    { type: 'start', level: 'meadow', checkpoint: true }, { type: 'resume', level: 'meadow' }
  ]);
  game.send('pause');
  // Leaving play clears the reload mark, so a reload opens the menu again.
  assert.deepEqual(game.send('pause-menu', { choice: 'main' }), [{ type: 'resume', level: null }, { type: 'focus', state: 'menu' }]);
  assert.deepEqual(game.send('menu', { choice: 'new' }), [{ type: 'focus', state: 'confirm' }]);
  assert.equal(game.flow.back, 'menu');
  assert.deepEqual(game.send('confirm-no'), [{ type: 'focus', state: 'menu' }]);
  game.send('menu', { choice: 'new' });
  assert.deepEqual(game.send('confirm-yes'), [{ type: 'save', checkpoint: null, newGame: true }, { type: 'resume', level: 'temple' }, { type: 'load', stage: 'temple' }]);
  assert.equal(game.flow.state, 'loading');
  assert.equal(game.flow.level, 'temple');
  assert.equal(game.flow.checkpoint, false);
  assert.equal(game.flow.seen, true);
  game.send('load-failed');
  assert.equal(game.flow.water.failed, true);
  assert.deepEqual(game.send('retry'), [{ type: 'load', stage: 'temple' }]);
  assert.equal(game.flow.water.failed, false);
  game.send('loaded');
  assert.equal(game.flow.state, 'prologue');
  // Continue hands over only a hero that was never played.
  const fresh = boot({ seen: true });
  assert.deepEqual(fresh.send('menu', { choice: 'continue' }), [
    { type: 'start', level: 'meadow', from: 'shore', keep: true }, { type: 'resume', level: 'meadow' }
  ]);
  fresh.send('pause');
  fresh.send('pause-menu', { choice: 'main' });
  assert.deepEqual(fresh.send('menu', { choice: 'continue' }), [
    { type: 'start', level: 'meadow', from: 'shore' }, { type: 'resume', level: 'meadow' }
  ]);
  fresh.send('pause');
  assert.deepEqual(fresh.send('pause-menu', { choice: 'main', down: true }), [
    { type: 'resume', level: null }, { type: 'start', level: 'meadow', from: 'shore' }, { type: 'focus', state: 'menu' }
  ]);
  assert.equal(fresh.flow.fresh, true);
  fresh.send('save-updated', { seen: true, checkpoint: saved });
  assert.equal(fresh.flow.checkpoint, true);
  assert.deepEqual(fresh.send('menu', { choice: 'continue' }), [
    { type: 'start', level: 'meadow', checkpoint: true }, { type: 'resume', level: 'meadow' }
  ]);
});

test('skip works from every step of the prologue and from its pause and settings', () => {
  for (const events of [[], ['pause'], ['pause', 'settings']]) {
    const game = boot();
    for (const event of events) {
      if (event === 'settings') game.send('pause-menu', { choice: event });
      else game.send(event);
    }
    assert.deepEqual(game.send('skip'), [
      { type: 'save', seen: true }, { type: 'resume', level: null }, { type: 'veil', on: true }, { type: 'load', stage: 'meadow' }
    ]);
    assert.equal(game.flow.state, 'water');
    assert.equal(game.flow.after, 'menu');
    game.send('load-failed');
    assert.equal(game.flow.water.failed, true);
    assert.deepEqual(game.send('retry'), [{ type: 'load', stage: 'meadow' }]);
    game.send('loaded');
    assert.equal(game.flow.state, 'water');
    assert.deepEqual(game.send('water-long'), [
      { type: 'veil', on: false }, { type: 'start', level: 'meadow', from: 'shore' }, { type: 'focus', state: 'menu' }
    ]);
  }
  const meadow = boot({ seen: true });
  meadow.send('menu', { choice: 'continue' });
  const before = meadow.flow;
  assert.deepEqual(meadow.send('skip'), []);
  assert.equal(meadow.flow, before);
});

test('pause and settings return to the place they came from', () => {
  for (const state of ['prologue', 'playing', 'choosing']) {
    const game = boot({ seen: state !== 'prologue' });
    if (state !== 'prologue') game.send('menu', { choice: 'continue' });
    if (state === 'choosing') game.send('offer');
    assert.equal(game.flow.state, state);
    assert.deepEqual(game.send('hidden'), [{ type: 'focus', state: 'paused' }]);
    assert.equal(game.flow.back, state);
    assert.equal(playable(game.flow), false);
    assert.deepEqual(game.send('hidden'), []);
    game.send('pause-menu', { choice: 'settings' });
    assert.equal(game.flow.state, 'settings');
    assert.equal(game.flow.back, 'paused');
    assert.deepEqual(game.send('back'), [{ type: 'focus', state: 'paused' }]);
    assert.equal(game.flow.back, state);
    assert.deepEqual(game.send('resume'), state === 'choosing' ? [{ type: 'focus', state }] : []);
    assert.equal(game.flow.state, state);
  }
  const menu = boot({ seen: true });
  const before = menu.flow;
  for (const type of ['hidden', 'loaded', 'water-long', 'offer', 'unknown']) {
    assert.deepEqual(menu.send(type), []);
    assert.equal(menu.flow, before);
  }
  menu.send('menu', { choice: 'settings' });
  assert.equal(menu.flow.back, 'menu');
  menu.send('pause');
  assert.equal(menu.flow.state, 'menu');
  menu.send('menu', { choice: 'credits' });
  menu.send('back');
  assert.equal(menu.flow.state, 'menu');
});

test('a lost graphics context reloads into the checkpoint', () => {
  for (const [options, level] of [[{}, 'temple'], [{ seen: true, resume: 'temple' }, 'temple'],
    [{ seen: true, checkpoint: saved, resume: 'meadow' }, 'meadow'], [{ seen: true, checkpoint: saved }, null]]) {
    const loading = drive(make(options));
    loading.send('boot');
    assert.deepEqual(loading.send('lost'), [{ type: 'resume', level }, { type: 'reload' }]);
  }
  const restart = boot({ seen: true, checkpoint: saved });
  restart.send('menu', { choice: 'new' });
  restart.send('confirm-yes');
  assert.deepEqual(restart.send('lost'), [{ type: 'resume', level: 'temple' }, { type: 'reload' }]);
  const game = boot({ seen: true, checkpoint: saved });
  game.send('menu', { choice: 'continue' });
  assert.deepEqual(game.send('lost'), [{ type: 'resume', level: 'meadow' }, { type: 'reload' }]);
  assert.equal(game.flow.state, 'loading');
  const resumed = drive(make({ seen: true, checkpoint: saved, resume: 'meadow' }));
  assert.deepEqual(resumed.send('boot'), [{ type: 'load', stage: 'meadow' }]);
  assert.deepEqual(resumed.send('loaded'), [{ type: 'start', level: 'meadow', checkpoint: true }, { type: 'resume', level: 'meadow' }]);
  assert.equal(resumed.flow.state, 'playing');
  const intro = boot();
  assert.deepEqual(intro.send('lost'), [{ type: 'resume', level: 'temple' }, { type: 'reload' }]);
  const temple = drive(make({ seen: true, resume: 'temple' }));
  assert.deepEqual(temple.send('boot'), [{ type: 'load', stage: 'temple' }]);
  assert.deepEqual(temple.send('loaded'), [{ type: 'start', level: 'temple' }, { type: 'resume', level: 'temple' }]);
  assert.equal(temple.flow.state, 'prologue');
  const nested = boot();
  nested.send('pause');
  nested.send('pause-menu', { choice: 'settings' });
  assert.deepEqual(nested.send('lost'), [{ type: 'resume', level: 'temple' }, { type: 'reload' }]);
  const menu = boot({ seen: true });
  assert.deepEqual(menu.send('lost'), [{ type: 'resume', level: null }, { type: 'reload' }]);
  const at = drive(make({ at: { level: 'temple', step: 'climb' }, seen: true, checkpoint: saved, resume: 'meadow' }));
  assert.deepEqual(at.send('boot'), [{ type: 'load', stage: 'temple' }]);
  assert.deepEqual(at.send('loaded'), [{ type: 'start', level: 'temple', step: 'climb' }]);
  assert.equal(at.flow.state, 'prologue');
  // Behind the water on the way to the shore, a reload goes on to the shore.
  const fall = boot();
  fall.send('won', { level: 'temple' });
  assert.deepEqual(fall.send('lost'), [{ type: 'resume', level: 'shore' }, { type: 'reload' }]);
  const shore = drive(make({ seen: true, resume: 'shore' }));
  assert.deepEqual(shore.send('boot'), [{ type: 'load', stage: 'meadow' }]);
  assert.deepEqual(shore.send('loaded'), [{ type: 'start', level: 'meadow', from: 'shore' }, { type: 'scene', name: 'shore' }]);
  assert.equal(shore.flow.state, 'shore');
});
