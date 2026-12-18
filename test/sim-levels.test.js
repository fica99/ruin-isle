import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkpoint, choose, createRun, readCheckpoint, step } from '../src/sim.js';

test('a checkpoint survives JSON and restores its step; broken values are null', () => {
  function restore(run, chests = run.story.chests, gates = run.gates) {
    const wanted = {
      v: 1, level: run.level, seed: run.seed, step: run.stepName, cards: run.cards,
      solved: run.story.solved, gentle: run.story.gentle && !run.story.solved, chests
    };
    const saved = checkpoint(run);
    assert.deepEqual(saved, wanted);
    const value = JSON.parse(JSON.stringify({ ...saved, status: 'down', chests: { ...saved.chests, other: 'open' } }));
    const cleaned = readCheckpoint(value);
    assert.deepEqual(cleaned, wanted);
    assert.notEqual(cleaned.cards, value.cards);
    assert.notEqual(cleaned.chests, value.chests);
    const restored = createRun({ checkpoint: value, level: 'other', step: 'other', seed: 0, from: 'shore', firstVisit: true });
    assert.deepEqual(checkpoint(restored), wanted);
    assert.deepEqual(restored.story.chests, chests);
    assert.deepEqual(restored.gates, gates);
    assert.equal(restored.hero.hearts, run.hero.maxHearts);
    assert.equal(restored.status, 'play');
    assert.equal(restored.offer, null);
    assert.equal(restored.enemies.length, { grass: 2, puzzle: 0, court: 4, warden: 1, end: 0 }[saved.step]);
    step(restored);
    assert.equal(restored.stepTick, 1);
    return restored;
  }

  function walkPuzzle(run) {
    for (const [x, z] of [[-2.6, 23], [-2.9, 13], [-1, 7], [0, 2], [0, -13]]) {
      for (let i = 0; i < 600 && run.status === 'play' && run.stepName === 'puzzle'; i++) {
        const dx = x - run.hero.x, dz = z - run.hero.z, gap = Math.hypot(dx, dz);
        if (gap < .12) break;
        step(run, { x: dx / gap, z: dz / gap });
      }
    }
  }

  const [{ seed, firstVisit, inputs }] = JSON.parse(readFileSync(new URL('./meadow-replay.json', import.meta.url), 'utf8'));
  const run = createRun({ seed, firstVisit });
  const checked = ['grass'];
  const grass = checkpoint(restore(run));
  for (const part of inputs.split(' ')) {
    const [, count = 1, order] = part.match(/^(?:(\d+)\*)?(.*)$/);
    for (let i = 0; i < Number(count); i++) {
      const [x, z, press = ''] = order.split(',');
      const events = order[0] === '#' ? choose(run, Number(order.slice(1)))
        : step(run, { x: Number(x), z: Number(z), strike: press.includes('s'), dash: press.includes('d') });
      const entered = events.findIndex(e => e.type === 'step');
      const chest = events.find(e => e.type === 'chest');
      if (entered !== -1) {
        assert.deepEqual(events[entered + 1], { type: 'checkpoint' });
        const restored = restore(run);
        checked.push(run.stepName);
        if (run.stepName === 'end') {
          for (let i = 0; i < restored.tuning.stage.win; i++) step(restored);
          assert.equal(restored.status, 'won');
        }
      } else if (chest) {
        assert.equal(run.status, 'choosing');
        assert.equal(run.story.chests[chest.which], 'open');
        const restored = restore(run, { ...run.story.chests, [chest.which]: chest.which === 'small' ? 'shut' : 'hidden' });
        if (chest.which === 'small') {
          walkPuzzle(restored);
          assert.deepEqual(restored.offer, run.offer);
        }
        checked.push(chest.which);
      } else if (events[0]?.type === 'card') {
        assert.deepEqual(events.at(-1), { type: 'checkpoint' });
        const restored = restore(run);
        if (restored.stepName === 'puzzle') {
          walkPuzzle(restored);
          assert.equal(restored.stepName, 'court');
        }
        checked.push('reward in ' + run.stepName);
      } else if (events.some(e => e.type === 'solved')) {
        assert.equal(run.gates.front, 'opening');
        restore(run, run.story.chests, { ...run.gates, front: 'open' });
        checked.push('solved in ' + run.stepName);
      }
    }
  }
  assert.deepEqual(checked, ['grass', 'puzzle', 'solved in puzzle', 'small', 'reward in puzzle', 'court', 'big', 'reward in court', 'warden', 'end']);

  // The gentle first puzzle comes back gentle, until it is solved.
  for (const step of ['grass', 'puzzle']) {
    const first = createRun({ seed: 5, step, firstVisit: true });
    const again = createRun({ checkpoint: JSON.parse(JSON.stringify(checkpoint(first))) });
    assert.deepEqual(again.story.mirrors, { A: 6, B: 1 });
    assert.equal(createRun({ checkpoint: { ...checkpoint(first), gentle: undefined } }).story.gentle, false);
  }

  const heart = createRun({ seed: 2, step: 'warden' });
  assert.ok(heart.cards.includes('heart'));
  heart.hero.hearts = 1;
  const warden = checkpoint(restore(heart));
  const tuning = { ...heart.tuning, hero: { ...heart.tuning.hero, hearts: 3 } };
  const tuned = createRun({ checkpoint: warden, tuning });
  assert.equal(tuned.tuning, tuning);
  assert.equal(tuned.hero.hearts, 3 + tuning.cards.heart);

  assert.equal(readCheckpoint({ ...warden, gentle: true }), null);

  const broken = [
    null, undefined, false, 3, 'meadow', [], {}, { ...grass, v: 2 },
    { ...grass, level: 'temple' }, { ...grass, level: 'toString' }, { ...grass, step: 'climb' },
    ...[-1, 2 ** 32, 1.5, NaN, '19'].map(seed => ({ ...grass, seed })),
    { ...warden, cards: null }, { ...warden, cards: ['wind', 'unknown'] },
    { ...warden, cards: ['heart', 'heart'] }, { ...warden, cards: ['heart'] },
    { ...warden, step: 'puzzle' }, { ...warden, solved: false },
    { ...grass, solved: true }, { ...grass, step: 'court' }, { ...grass, solved: 'false' },
    { ...grass, chests: null }, { ...grass, chests: { small: 'open', big: 'hidden' } },
    { ...warden, chests: { small: 'open', big: 'hidden' } },
    { ...warden, chests: { small: 'shut', big: 'gone' } },
    { v: 1, level: 'temple', seed: 1, step: 'climb', cards: ['heart'] }
  ];
  for (const value of broken) {
    assert.equal(readCheckpoint(value), null);
    const fallback = createRun({ checkpoint: value, seed: 42, step: 'puzzle', firstVisit: true });
    assert.equal(fallback.seed, 42);
    assert.equal(fallback.stepName, 'puzzle');
    assert.deepEqual(fallback.story.mirrors, { A: 6, B: 1 });
  }
});
