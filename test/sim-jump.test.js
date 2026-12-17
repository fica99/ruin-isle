import assert from 'node:assert/strict';
import test from 'node:test';
import { addEnemy } from '../src/enemies.js';
import { LEVELS } from '../src/levels/index.js';
import { STAIRS } from '../src/levels/temple/land.js';
import { createRun, step } from '../src/sim.js';
import { TUNING } from '../src/tuning.js';

const { jump, dash, hero: runner } = TUNING;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
const advance = (run, ticks, input) => Array.from({ length: ticks }, () => step(run, input)).flat();

function flat() {
  const run = createRun({ step: 'puzzle', tuning: TUNING });
  const x = 0, z = -6, y = LEVELS.meadow.height(x, z);
  Object.assign(run.hero, { x, z, y, px: x, pz: z, py: y, fx: 1, fz: 0, safe: { x, z } });
  return run;
}

test('a jump rises 1.25 m, lasts 40 ticks, carries 3.67 m at a run, and early and late presses count', () => {
  for (const ramp of [0, runner.ramp]) {
    const run = flat(), { hero } = run;
    advance(run, ramp, { x: 1 });
    const { x, y } = hero;
    let peak = y;
    for (let tick = 1; tick <= jump.air; tick++) {
      const events = step(run, { x: 1, jump: true });
      assert.equal(events.some(e => e.type === 'jump'), tick === 1);
      assert.equal(events.some(e => e.type === 'land'), tick === jump.air);
      assert.equal(hero.air, tick === jump.air ? 0 : tick);
      peak = Math.max(peak, hero.y);
    }
    near(peak - y, 1.25);
    near(hero.y, y);
    near(hero.x - x, (jump.air - (ramp ? 0 : runner.ramp / 2)) * runner.speed / 60);
    if (ramp) assert.equal((hero.x - x).toFixed(2), '3.67');
    assert.ok(!advance(run, jump.air, { jump: true }).some(e => e.type === 'jump'));
    assert.equal(hero.air, 0);
  }

  for (const early of [8, 9]) {
    const run = flat();
    step(run, { jump: true });
    advance(run, jump.air - early - 1);
    assert.ok(!step(run, { jump: true }).some(e => e.type === 'jump'));
    advance(run, early - 1);
    assert.equal(run.hero.air, 0);
    assert.equal(advance(run, 2).filter(e => e.type === 'jump').length, early === 8 ? 1 : 0);
  }

  const run = flat();
  step(run, { jump: true });
  assert.ok(!step(run, { strike: true }).some(e => e.type === 'windup'));
  assert.ok(!advance(run, jump.air - 3).some(e => e.type === 'windup'));
  assert.deepEqual(step(run).map(e => e.type), ['land', 'windup']);

  // Both pressed in the air: the jump goes first, as on the ground.
  const both = flat();
  step(both, { jump: true });
  advance(both, jump.air - 5);
  step(both, { jump: true, strike: true });
  assert.deepEqual(advance(both, 4).map(e => e.type), ['land', 'jump']);
});

test('one dash in the air keeps the height and a second one waits for the ground', () => {
  const run = flat(), { hero } = run;
  step(run, { jump: true });
  advance(run, 12);
  const y = hero.y;
  assert.ok(step(run, { dash: true }).some(e => e.type === 'dash'));
  assert.equal(hero.airDash, true);
  near(hero.y, y);
  for (let i = 1; i < dash.time; i++) {
    step(run);
    near(hero.y, y);
  }
  // Clear the cooldown to exercise the air limit on its own.
  hero.dashCooldown = 0;
  assert.ok(!step(run, { dash: true }).some(e => e.type === 'dash'));
  near(hero.y, y);
  assert.equal(run.buffer.dash, true);
  const events = advance(run, jump.air + 2);
  const land = events.findIndex(e => e.type === 'land');
  assert.ok(land >= 0 && events.findIndex(e => e.type === 'dash') > land);
});

test('the hole takes a walker and gives him back at the edge, a jumper crosses it with reach to spare', () => {
  const { temple } = LEVELS, { lip, north: far } = STAIRS;
  function approach(z) {
    const run = createRun({ level: 'temple' });
    for (let i = 0; run.hero.z > z; i++) {
      assert.ok(i < 3000, `stuck at ${run.hero.z}`);
      step(run, { z: -1 });
    }
    return run;
  }
  function dropsAndReturns(run) {
    const hearts = run.hero.hearts, events = [];
    for (let i = 0; i < 200 && events.length < 2 && run.hero.z > far; i++) {
      events.push(...step(run, { z: -1 }).filter(e => e.type === 'fell' || e.type === 'back'));
    }
    assert.deepEqual(events.map(e => e.type), ['fell', 'back']);
    assert.ok(run.hero.z >= lip && run.hero.z <= lip + 2);
    assert.ok(!temple.hole(run.hero.x, run.hero.z, run));
    assert.equal(run.hero.hearts, hearts);
  }
  dropsAndReturns(approach(lip + 2));

  for (const [lead, rest] of [[1, false], [.3, true]]) {
    const run = approach(lip + lead);
    if (rest) step(run);
    const before = run.hero.z;
    const events = step(run, { z: -1, jump: true }).concat(advance(run, jump.air - 1, { z: -1 }));
    assert.deepEqual(events.filter(e => ['jump', 'land', 'fell'].includes(e.type)).map(e => e.type), ['jump', 'land']);
    assert.ok(run.hero.z < far);
    if (rest) assert.ok(lip - far <= .65 * (before - run.hero.z));
  }

  // Who walked over the edge has the six ticks of grace for a jump, but no dash to save him.
  for (const [late, saved] of [[2, true], [12, false]]) {
    const run = approach(lip);
    advance(run, late, { z: -1 });
    const events = step(run, { z: -1, jump: true, dash: !saved }).concat(advance(run, 60, { z: -1 }));
    assert.equal(events.some(e => e.type === 'jump'), saved);
    assert.equal(events.some(e => e.type === 'fell'), !saved);
    assert.ok(!events.some(e => e.type === 'dash'));
  }

  // Over a wide gap the moment of the dash decides; too low it meets the side of the far lip instead of climbing it.
  const ends = new Set();
  for (let moment = 1; moment < 60; moment++) {
    const run = createRun({ level: 'temple' }), { hero } = run;
    Object.assign(run.story, { crumble: -60 });
    Object.assign(hero, { z: -55.8, y: temple.height(0, -55.8) });
    const events = [];
    for (let i = 0; i < 80 && !events.some(e => e.type === 'land' || e.type === 'fell'); i++) {
      const { y } = hero;
      events.push(...step(run, { z: -1, jump: i === 0, dash: i === moment }));
      if (events.some(e => e.type === 'land')) assert.ok(hero.y - y <= TUNING.fall.depth, `lifted ${hero.y - y} at ${moment}`);
    }
    ends.add(events.at(-1).type);
  }
  assert.deepEqual(ends, new Set(['land', 'fell']));

  for (const [x, z] of [[0, -1], [0, 1], [1, 0]]) {
    const run = approach(lip + .3), start = run.hero.z;
    advance(run, dash.time, { x, z, dash: true });
    if (z < 0) {
      assert.ok(run.hero.z >= lip && run.hero.z < lip + .12);
      dropsAndReturns(run);
    } else {
      near(Math.hypot(run.hero.x, run.hero.z - start), dash.distance);
    }
  }
});

test('a low mark misses a jumper and hits a walker', () => {
  for (const jumping of [false, true]) {
    const run = flat(), { hero } = run;
    const enemy = addEnemy(run, 'blob', { x: hero.x + 1, z: hero.z }, 'recover', []);
    enemy.stateTicks = jump.air;
    const due = 10, cast = run.nextId++;
    Object.assign(enemy, { impact: due, cast });
    run.marks.push({ kind: 'circle', x: hero.x, z: hero.z, r: 1, total: due, due, t: 0,
      id: cast, cast, enemyId: enemy.id, low: true });
    const hearts = hero.hearts;
    step(run, { jump: jumping });
    const events = advance(run, due - 1, { x: -.2 });
    assert.equal(events.find(e => e.type === 'strike').cast, cast);
    assert.equal(events.find(e => e.type === 'hurt')?.cast, jumping ? undefined : cast);
    assert.equal(hero.hearts, hearts - Number(!jumping));
  }
});
