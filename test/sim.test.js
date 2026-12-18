import assert from 'node:assert/strict';
import test from 'node:test';
import { CARDS, deal } from '../src/cards.js';
import { addEnemy, distance, facingToward, touches } from '../src/enemies.js';
import { trace } from '../src/levels/meadow/puzzle.js';
import { choose, createRun, step } from '../src/sim.js';
import { PLACES, settle, walk } from '../src/levels/meadow/land.js';

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const RULES = deepFreeze({
  hero: { speed: 5.5, ramp: 5, radius: .35, hearts: 5, immune: 54 },
  sword: {
    times: [[5, 6, 9], [5, 6, 9], [7, 6, 17]], quick: [[4, 5, 7], [4, 5, 7], [6, 5, 13]],
    damage: [10, 10, 20], arcs: [120, 120, 200], freeze: [3, 3, 6],
    reach: 2.2, advance: .3, aimRange: 2.8, aimAngle: 50
  },
  dash: { distance: 3.6, time: 12, cooldown: 54 },
  jump: { apex: 1.25, air: 40, grace: 6, keep: 8, low: .35, hard: 9 },
  fall: { depth: .35, ticks: 36, margin: .8, immune: 30 },
  blob: { hp: 20, radius: .35, speed: 2.7, range: 2.1, tell: 52, reach: .9, recover: 38 },
  raider: { hp: 40, radius: .45, speed: 3.5, range: 2.1, tell: 57, reach: 2, arc: 100, recover: 48 },
  tusker: { hp: 50, radius: .6, speed: 3, range: 3.7, tell: 54, reach: 8, width: .65, charge: 11, crash: 72, recover: 48 },
  warden: {
    hp: 420, radius: .85, speed: 2.2, wake: 110, recover: 36, tired: 132, vulnerable: 1.5,
    slam: { tell: 60, reach: 2.4 }, sweep: { tell: 63, reach: 3, arc: 180 },
    stones: { times: [54, 90, 126], distances: [1.8, 3.8, 5.8], reach: 1 }
  },
  enemy: { gap: 24, spawn: 40, corpse: 40, flinch: 9, flinchGap: 90, push: .3, notice: 8, leash: 11 },
  cards: {
    edgeReach: .35, edgeArc: 20, windRange: 6, windSpeed: 18, windDamage: 15,
    emberTime: 180, emberGap: 15, stormDamage: 15, stormGap: 150, heart: 2
  },
  stage: { gate: 100, wavePause: 90, chestRise: 40, chestReach: 1.75, wakePause: 60, win: 60, retry: 90 }
});
const runAt = (stepName, extra = {}) => createRun({ step: stepName, tuning: RULES, ...extra });
const near = (actual, expected, error = 1e-6) => assert.ok(Math.abs(actual - expected) <= error, `${actual} ≠ ${expected}`);
const place = (point, x, z, fx = 0, fz = -1) => Object.assign(point, { x, z, px: x, pz: z, fx, fz });
const clone = run => JSON.parse(JSON.stringify(run));
const timed = (run, input) => step(run, input).map(event => ({ ...event, tick: run.tick }));
const called = (run, count, input = () => ({})) => Array.from({ length: count }, (_, i) => timed(run, input(i))).flat();

function until(run, condition, input = () => ({}), limit = 3000) {
  const events = [];
  for (let i = 0; i < limit && !condition(); i++) events.push(...timed(run, input(i)));
  assert.ok(condition(), `timed out at ${run.tick}, ${run.stepName}/${run.status}, hero (${run.hero.x.toFixed(2)}, ${run.hero.z.toFixed(2)})`);
  return events;
}

function idleEnemy(run, type, x, z) {
  const e = addEnemy(run, type, { x, z }, 'recover', []);
  Object.assign(e, { stateTicks: 10000, flinchAt: 10000 });
  return e;
}

function clearArena(stepName = 'puzzle') {
  const run = runAt(stepName);
  run.enemies = [];
  place(run.hero, 0, stepName === 'puzzle' ? 20 : -25);
  return run;
}

function assertLegal(run, point = run.hero, radius = RULES.hero.radius) {
  assert.ok(walk(point.x, point.z) + radius <= 1e-5);
  const legal = settle({ x: point.x, z: point.z }, radius, run.gates, run.solids);
  near(distance(point, legal), 0, 1e-5);
}

test('same seed, inputs and JSON restore produce the same run', () => {
  const a = runAt('court', { seed: 575 }), b = runAt('court', { seed: 575 });
  let restored;
  for (let i = 0; i < 2200; i++) {
    if (i === 400) restored = clone(a);
    const input = { x: Math.sin(i * .03), z: Math.cos(i * .03), strike: i % 19 === 0, dash: i % 79 === 0 };
    const expected = step(a, input);
    assert.deepEqual(step(b, input), expected);
    if (restored) assert.deepEqual(step(restored, input), expected);
  }
  assert.deepEqual(a, b);
  assert.deepEqual(clone(a), restored);
  const reduced = clone(a);
  reduced.reducedMotion = true;
  assert.deepEqual(called(a, 180), called(reduced, 180));
});

test('walking stays on land, outside colliders and at the same diagonal speed', () => {
  const straight = clearArena(), diagonal = clone(straight);
  const origin = { x: 0, z: 20 };
  called(straight, 30, () => ({ x: -1 }));
  called(diagonal, 30, () => ({ x: -1, z: 1 }));
  near(distance(straight.hero, origin), (30 - 2.5) * 5.5 / 60);
  near(distance(straight.hero, origin), distance(diagonal.hero, origin));
  const analog = clearArena();
  called(analog, 30, () => ({ x: -.5 }));
  near(distance(analog.hero, origin), distance(straight.hero, origin) / 2);

  const run = runAt('grass');
  for (let i = 0; i < 1800; i++) {
    step(run, { x: Math.sin(i / 78), z: Math.cos(i / 91), dash: i % 64 === 0 });
    assertLegal(run);
    for (const e of run.enemies) if (e.state !== 'dead') assertLegal(run, e, e.radius);
  }
  // Up the ledge from the cove to the old start, pushing against both of its edges on the way.
  for (const side of [0, -1, 1]) {
    const shore = runAt('grass', { from: 'shore' });
    for (const [x, z] of [[-18.6, 104.2], [-20.4, 101.6], [-18, 99.9], [-6.5, 99.9], [-3.6, 98.4], [-4.4, 94.6], [-12, 86]]) {
      walkTo(shore, x, z, .9);
      called(shore, 12, () => ({ x: side, z: side }));
      assertLegal(shore);
    }
    walkTo(shore, -12, 86);
  }
  const court = runAt('court');
  place(court.hero, -7, -14);
  for (let i = 0; i < 100; i++) {
    step(court, { z: -1 });
    assertLegal(court);
  }
  assert.ok(court.hero.z > -16, 'the pillar stops movement');
});

test('strike chain contacts at 5, 25, 47, ends at 70 and hits each enemy once', () => {
  const run = clearArena();
  const victim = idleEnemy(run, 'warden', 0, 18.4);
  const second = idleEnemy(run, 'blob', 1.25, 18.9);
  second.hp = 100;
  const events = until(run, () => run.tick === 71, () => ({ strike: [0, 12, 36].includes(run.tick) }));
  assert.deepEqual(events.filter(e => e.type === 'swing').map(e => [e.tick - 1, e.index]), [[5, 0], [25, 1], [47, 2]]);
  assert.deepEqual(events.filter(e => e.type === 'hit' && e.id === victim.id).map(e => e.damage), [10, 10, 20]);
  assert.deepEqual(events.filter(e => e.type === 'hit' && e.id === second.id).map(e => e.damage), [10, 10, 20]);
  assert.equal(run.hero.state, 'move');
  assert.equal(run.stats.strikes, 3);

  const held = clearArena();
  assert.equal(called(held, 100, () => ({ strike: true })).filter(e => e.type === 'swing').length, 1);
  const buffer = clearArena();
  idleEnemy(buffer, 'warden', 0, 18.5);
  until(buffer, () => buffer.freeze > 0, i => ({ strike: i === 0 }));
  const frozenTick = buffer.tick;
  assert.deepEqual(step(buffer, { strike: true }), []);
  assert.deepEqual(step(buffer), []);
  assert.deepEqual(step(buffer), []);
  assert.equal(buffer.tick, frozenTick);
  assert.equal(until(buffer, () => buffer.tick >= 26).filter(e => e.type === 'swing')[0].index, 1);
});

test('strike assists the nearest eligible enemy and respects walls and sector edges', () => {
  const run = clearArena();
  const close = idleEnemy(run, 'raider', .8, 18.4);
  idleEnemy(run, 'blob', -.8, 18);
  const behind = idleEnemy(run, 'blob', 0, 21);
  const { fx, fz } = facingToward(run.hero, close);
  const events = called(run, 15, i => ({ strike: i === 0 }));
  near(run.hero.fx, fx);
  near(run.hero.fz, fz);
  assert.equal(events.find(e => e.type === 'hit').id, close.id);
  assert.equal(behind.hp, 20);

  const wall = clearArena();
  place(wall.hero, 0, 2.67);
  const hidden = idleEnemy(wall, 'raider', 0, .84);
  assert.ok(!called(wall, 20, i => ({ strike: i === 0 })).some(e => e.type === 'hit'));
  assert.equal(hidden.hp, 40);
  near(wall.hero.z, 2.65);
  assertLegal(wall);
  for (const offset of [.349, .351]) {
    const edge = clearArena();
    const angle = Math.PI / 3;
    const victim = idleEnemy(edge, 'blob', Math.sin(angle) * 1.8 + Math.cos(angle) * offset,
      19.7 - Math.cos(angle) * 1.8 + Math.sin(angle) * offset);
    called(edge, 13, i => ({ strike: i === 0 }));
    assert.equal(victim.hp, offset < .35 ? 10 : 20);
  }
  const mirror = clearArena();
  place(mirror.hero, 1.4, 13.5);
  idleEnemy(mirror, 'raider', 2.65, 12.3);
  const turns = called(mirror, 13, i => ({ strike: i === 0 }));
  assert.ok(turns.some(e => e.type === 'mirror' && e.name === 'B'));
  near(mirror.hero.fx, 0);
});

test('dash distance, invulnerability, cooldown and first legal recovery cancel', () => {
  const run = clearArena();
  const path = called(run, 12, i => ({ x: 1, dash: i === 0 }));
  near(run.hero.x, 3.6);
  assert.equal(path.filter(e => e.type === 'dash').length, 1);
  const again = called(run, 43, i => ({ dash: i === 0 }));
  assert.equal(again.find(e => e.type === 'dash').tick, 55);
  const buffer = clearArena();
  const events = called(buffer, 35, i => ({ strike: i === 0 || i === 7, dash: i === 2 }));
  assert.deepEqual(events.filter(e => e.type === 'dash').map(e => e.tick), [12]);
  assert.equal(events.filter(e => e.type === 'swing').length, 1);

  const wall = clearArena();
  place(wall.hero, 0, 4.2);
  called(wall, 12, i => ({ dash: i === 0 }));
  near(wall.hero.z, 2.65);
  assertLegal(wall);
  const escape = threat('blob');
  const start = escape.tick;
  const noDamage = called(escape, 58, i => ({ z: -1, dash: i === 49 }));
  assert.equal(noDamage.find(e => e.type === 'dash').tick, start + 50);
  assert.equal(escape.hero.hearts, 5);
});

test('a hit costs one heart, immunity holds, and retries preserve progress', () => {
  const run = threat('blob');
  const impact = run.tick + 52;
  until(run, () => run.tick === impact);
  assert.equal(run.hero.hearts, 4);
  assert.equal(run.hero.immune, 54);
  assert.equal(run.stats.hitsTaken, 1);
  called(run, 53);
  assert.equal(run.hero.immune, 1);
  assert.equal(run.hero.hearts, 4);
  called(run, 1);
  assert.equal(run.hero.immune, 0);

  for (const name of ['grass', 'puzzle', 'court', 'warden']) {
    const attempt = threat('blob', { stepName: name });
    attempt.hero.hearts = 1;
    const mirrors = { ...attempt.story.mirrors }, cards = [...attempt.cards], chests = { ...attempt.story.chests };
    until(attempt, () => attempt.status === 'down');
    assert.equal(attempt.stats.deaths, 1);
    assert.deepEqual(attempt.lastHit, { type: 'blob', move: 'blob' });
    called(attempt, 89);
    assert.equal(attempt.status, 'down');
    assert.deepEqual(step(attempt).find(e => e.type === 'retry'), { type: 'retry', step: name });
    assert.deepEqual(attempt.story.mirrors, mirrors);
    assert.deepEqual(attempt.cards, cards);
    assert.deepEqual(attempt.story.chests, chests);
    assert.equal(attempt.hero.hearts, attempt.hero.maxHearts);
    assert.equal(attempt.hero.dashCooldown, 0);
    assert.equal(attempt.projectiles.length + attempt.marks.length, 0);
    assert.equal(attempt.enemies.length, { grass: 2, puzzle: 0, court: 4, warden: 1 }[name]);
  }
  const rewarded = threat('blob');
  rewarded.cards = ['edge', 'heart'];
  rewarded.story.chests.big = 'gone';
  rewarded.hero.hearts = 1;
  until(rewarded, () => rewarded.status === 'down');
  called(rewarded, 90);
  assert.equal(rewarded.story.chests.big, 'gone');
  assert.deepEqual(rewarded.cards, ['edge', 'heart']);
  assert.equal(rewarded.hero.hearts, 7);
  assert.deepEqual(rewarded.enemies.map(e => e.type), ['blob', 'blob', 'blob', 'raider']);
});

function walkTo(run, x, z, gap = .12) {
  return until(run, () => distance(run.hero, { x, z }) <= gap, () => towards(run.hero, { x, z }), 1600);
}

function towards(hero, point) {
  const { fx, fz } = facingToward(hero, point);
  return { x: fx, z: fz };
}

function turn(run, name, count) {
  const point = PLACES['mirror' + name];
  walkTo(run, point.x, 15);
  walkTo(run, point.x, 13.45);
  const events = [];
  for (let i = 0; i < count; i++) events.push(...called(run, 21, tick => ({ z: -1, strike: tick === 0 })));
  assert.equal(events.filter(e => e.type === 'mirror' && e.name === name).length, count);
  return events;
}

test('the mirror trace has one solution, seeded starts work, and both sockets are reachable', () => {
  const gates = { front: 'shut', court: 'shut', far: 'shut' };
  const winners = [];
  for (let A = 0; A < 8; A++) for (let B = 0; B < 8; B++) {
    if (trace({ A, B }, gates).fed.eye) winners.push({ A, B });
  }
  assert.deepEqual(winners, [{ A: 7, B: 3 }]);
  assert.deepEqual(trace(winners[0], gates).points, [PLACES.source, PLACES.mirrorA, PLACES.mirrorB, PLACES.eye]
    .map(({ x, z }) => ({ x, z })));
  assert.equal(trace({ A: 3, B: 3 }, gates).points.length, 2);
  const seeds = new Set();
  for (let seed = 0; seed < 256; seed++) {
    const run = runAt('puzzle', { seed });
    const strikes = (7 - run.story.mirrors.A + 8) % 8 + (3 - run.story.mirrors.B + 8) % 8;
    assert.ok(strikes >= 2 && strikes <= 5);
    assert.equal(run.story.beam.fed.eye, false);
    seeds.add(JSON.stringify(run.story.mirrors));
  }
  assert.equal(seeds.size, 18);

  const first = runAt('puzzle', { firstVisit: true });
  assert.deepEqual(first.story.mirrors, { A: 6, B: 1 });
  turn(first, 'A', 1);
  assert.equal(first.gates.front, 'shut');
  assert.equal(first.story.beam.fed.B, true);
  const events = turn(first, 'B', 2);
  assert.equal(first.gates.front, 'opening');
  assert.equal(events.filter(e => e.type === 'solved').length, 1);
  assert.ok(events.some(e => e.type === 'fed' && e.name === 'eye'));
  called(first, 99 - first.gateTick.front);
  assert.equal(first.gates.front, 'opening');
  assert.ok(step(first).some(e => e.type === 'gate' && e.name === 'front' && e.open));
  assert.deepEqual(first.story.beam.fed, { A: true, B: true, eye: true });
});

function threat(type, { pillar = false, move = 'slam', stepName = 'court', far = false } = {}) {
  const run = clearArena(stepName);
  place(run.hero, pillar ? 5.82 : 0, stepName === 'grass' ? 78 : stepName === 'puzzle' ? 20 : pillar ? -16.6 : -23);
  const span = RULES.hero.radius + RULES[type].radius + .02;
  const e = addEnemy(run, type, {
    x: run.hero.x - (far ? 8 : span), z: run.hero.z
  }, 'move', []);
  if (type === 'warden') {
    e.moveIndex = ['slam', 'sweep', 'stones'].indexOf(move);
    run.stepName = 'warden';
  }
  const events = until(run, () => e.state === 'tell');
  assert.equal(events.at(-1).type, 'tell');
  return run;
}

test('ordinary enemies show full tells and allow walking and dash escapes, including at a pillar', () => {
  for (const type of ['blob', 'raider', 'tusker']) for (const pillar of [false, true]) {
    const still = threat(type, { pillar });
    const begin = still.tick, tell = RULES[type].tell;
    const events = called(still, tell + (type === 'tusker' ? 12 : 0));
    assert.equal(events.find(e => e.type === 'strike').tick - begin, tell);
    assert.ok(events.some(e => e.type === 'hurt'), `${type} at pillar ${pillar}`);
    for (const dash of [false, true]) {
      const run = threat(type, { pillar });
      const dodge = called(run, 125, i => ({
        x: i >= 21 && !pillar && type !== 'tusker' ? 1 : 0,
        z: i >= 21 && (pillar || type === 'tusker') ? -1 : 0, dash: dash && i === 21
      }));
      assert.ok(!dodge.some(e => e.type === 'hurt'), `${type} escape, pillar ${pillar}, dash ${dash}`);
      assertLegal(run);
    }
    for (const dash of [false, true]) {
      const locked = threat(type, { pillar });
      called(locked, 21);
      Object.assign(locked.hero, { state: 'strike', stateTick: 0, strikeIndex: 2, fz: 1 });
      const side = pillar || type === 'tusker';
      const dodge = called(locked, tell - 21 + (type === 'tusker' ? 14 : 0), i => ({
        x: side ? 0 : 1, z: side ? -1 : 0, dash: dash && i === 0
      }));
      assert.ok(!dodge.some(e => e.type === 'hurt'), `${type} during a third strike, pillar ${pillar}, dash ${dash}`);
      if (dash) assert.ok(dodge.some(e => e.type === 'dash'));
    }
  }
  const crash = threat('tusker', { pillar: true });
  const ev = called(crash, 80);
  assert.ok(ev.some(e => e.type === 'crash'));
  assert.equal(crash.enemies[0].stateTicks, 72);
  assertLegal(crash);
  assertLegal(crash, crash.enemies[0], crash.enemies[0].radius);
});

test('two attack tokens, a 24 tick impact gap and exclusive tusker charge hold against three bots', () => {
  for (const hp of [10, 40]) {
    const run = threat('raider');
    run.enemies[0].hp = hp;
    called(run, 51);
    const events = called(run, 6, i => ({ x: -1, strike: i === 0 }));
    assert.ok(events.some(e => e.type === (hp === 10 ? 'kill' : 'flinch')));
    assert.ok(!events.some(e => e.type === 'strike' || e.type === 'hurt'));
    assert.equal(run.marks.length, 0);
  }
  for (const style of ['mixed', 'dash', 'circle']) {
    const run = clearArena('court');
    run.cards = [];
    for (const [type, x, z] of [['blob', -2, -25], ['raider', 3, -25], ['tusker', 0, -21], ['blob', 2, -27]]) {
      addEnemy(run, type, { x, z }, 'move', []);
    }
    let impact = -24, strikes = 0, tuskers = 0;
    for (let i = 0; i < 2600; i++) {
      const move = style === 'dash' ? {} : { x: Math.cos(i / 53), z: Math.sin(i / 53) };
      for (const event of timed(run, { ...move, dash: style !== 'circle' && i % 57 === 0 })) {
        if (event.type === 'strike') {
          assert.ok(event.tick - impact >= 24);
          impact = event.tick;
          strikes++;
          if (event.enemyType === 'tusker') tuskers++;
        }
        if (event.type === 'retry') impact = -24;
      }
      const owners = new Set(run.marks.map(mark => mark.enemyId));
      assert.ok(owners.size <= 2);
      if (run.enemies.some(e => e.type === 'tusker' && (e.state === 'tell' || e.state === 'strike'))) {
        assert.equal(owners.size, 1);
      }
    }
    assert.ok(strikes >= 6, style);
    assert.ok(tuskers >= 1, style);
  }
});

test('Warden orders slam, sweep and stones, then tires, with readable escape timings', () => {
  const waking = runAt('warden');
  const statue = waking.enemies[0];
  place(waking.hero, statue.x, statue.z + 1.4);
  const wakeEvents = called(waking, 109, i => ({ strike: i % 21 === 0 }));
  assert.equal(statue.state, 'wake');
  assert.equal(statue.hp, 420);
  assert.ok(!wakeEvents.some(e => e.type === 'hit' || e.type === 'hurt'));
  step(waking);
  assert.notEqual(statue.state, 'wake');
  assert.ok(distance(statue, PLACES.statue) <= 2.2 / 60 + 1e-6);
  const order = threat('warden');
  const events = called(order, 495);
  assert.deepEqual(events.filter(e => e.type === 'tell').slice(0, 3).map(e => e.move), ['sweep', 'stones', 'slam']);
  const stones = events.filter(e => e.type === 'stone'), casting = events.find(e => e.type === 'tell' && e.move === 'stones');
  assert.deepEqual(stones.map(e => [e.index, e.tick - casting.tick]), [[0, 54], [1, 90], [2, 126]]);
  assert.equal(stones[2].tick, events.find(e => e.type === 'tired').tick);
  for (const [move, time] of [['slam', 60], ['sweep', 63], ['stones', 54]]) {
    const still = threat('warden', { move });
    const start = still.tick;
    assert.equal(called(still, time).find(e => e.type === 'strike').tick - start, time);
    assert.equal(still.hero.hearts, 4);
    for (const dash of [false, true]) {
      const run = threat('warden', { move });
      const evasions = called(run, move === 'stones' ? 126 : time, i => ({
        x: i >= 21 && move !== 'stones' ? 1 : 0,
        z: i >= 21 && move === 'stones' ? -1 : 0, dash: dash && i === 21
      }));
      assert.ok(!evasions.some(e => e.type === 'hurt'), `${move} dash ${dash}`);
    }
  }
  const punish = threat('warden', { move: 'stones' });
  const warden = punish.enemies[0];
  called(punish, 126, i => ({ z: i >= 21 ? -1 : 0 }));
  assert.equal(warden.state, 'tired');
  assert.equal(warden.stateTicks, 132);
  place(punish.hero, warden.x + 1.6, warden.z, -1, 0);
  assert.ok(called(punish, 9, i => ({ strike: i === 0 })).some(e => e.type === 'hit' && e.damage === 15));
  const far = threat('warden', { far: true });
  assert.ok(called(far, 70).some(e => e.type === 'hurt'));
  const orbit = threat('warden');
  const boss = orbit.enemies[0];
  const circular = called(orbit, 60, () => {
    const { fx, fz } = facingToward(boss, orbit.hero);
    return { x: -fz - .28 * fx, z: fx - .28 * fz };
  });
  assert.ok(circular.some(e => e.type === 'hurt'), 'a close orbit intersects the radial mark');
});

function select(run, id) {
  run.offer = deal(run.seed, run.cards);
  run.status = 'choosing';
  return choose(run, run.offer.indexOf(id));
}

function cardArena(...cards) {
  const seed = Array.from({ length: 500 }, (_, i) => i).find(seed =>
    cards.every((id, i) => deal(seed, cards.slice(0, i)).includes(id)));
  assert.notEqual(seed, undefined);
  const run = clearArena();
  run.seed = seed;
  for (const id of cards) assert.ok(select(run, id).some(e => e.type === 'card' && e.id === id));
  return run;
}

const combo = run => until(run, () => run.stats.strikes === 3,
  i => ({ strike: i === 0 || run.tick === 11 || run.tick === 30 }));

test('cards freeze offers, apply each effect and compose in both orders for every pair', () => {
  const pause = clearArena();
  pause.status = 'choosing';
  pause.offer = deal(pause.seed, []);
  const copy = clone(pause);
  assert.deepEqual(step(pause, { x: 1, strike: true, dash: true }), []);
  assert.deepEqual(pause, copy);
  assert.deepEqual(choose(pause, -1), []);
  for (let seed = 0; seed < 52; seed++) {
    const first = deal(seed, []);
    assert.equal(new Set(first).size, 3);
    for (const card of first) {
      const second = deal(seed, [card]);
      assert.equal(new Set(second).size, 3);
      assert.ok(!second.includes(card));
    }
  }
  const ids = CARDS.map(c => c.id);
  for (const a of ids) for (const b of ids.filter(id => id !== a)) {
    const run = cardArena(a, b), expected = new Set([a, b]);
    assert.deepEqual(run.cards, [a, b]);
    assert.equal(run.hero.hearts, expected.has('heart') ? 7 : 5);
    const victim = idleEnemy(run, 'warden', 0, 18.3);
    const events = combo(run);
    assert.deepEqual(events.filter(e => e.type === 'swing').map(e => e.tick - 1),
      expected.has('quick') ? [4, 20, 38] : [5, 25, 47]);
    const swing = events.find(e => e.type === 'swing');
    near(swing.reach, expected.has('edge') ? 2.55 : 2.2);
    near(swing.half, (expected.has('edge') ? 70 : 60) * Math.PI / 180);
    const aftermath = called(run, 12);
    assert.equal(aftermath.filter(e => e.type === 'windHit').length, expected.has('wind') ? 1 : 0);
    assert.equal(events.filter(e => e.type === 'burn').length, expected.has('ember') ? 1 : 0);
    const storms = called(run, 55, i => ({ dash: i === 0 }));
    assert.equal(storms.filter(e => e.type === 'dashHit' && e.id === victim.id).length, expected.has('storm') ? 1 : 0);
  }
  assert.ok(!combo(cardArena('wind')).some(e => e.type === 'wind'));
  const ember = cardArena('ember');
  const victim = idleEnemy(ember, 'warden', 0, 18.3);
  const events = combo(ember);
  assert.equal(events.filter(e => e.type === 'burn').length, 1);
  until(ember, () => !victim.burn);
  near(victim.hp, 420 - 40 - 14);
  const storm = cardArena('storm');
  const target = idleEnemy(storm, 'warden', 0, 18.3);
  for (let i = 0; i < 3; i++) {
    const z = i % 2 ? 1 : -1;
    called(storm, 54, tick => ({ z: tick < 12 ? z : 0, dash: tick === 0 }));
    near(target.hp, 405);
  }
  assert.ok(called(storm, 12, i => ({ z: 1, dash: i === 0 })).some(e => e.type === 'dashHit'));
  near(target.hp, 390);
  const wall = cardArena('storm');
  place(wall.hero, 0, 4);
  const blocked = idleEnemy(wall, 'raider', 0, .8);
  assert.ok(!called(wall, 12, i => ({ dash: i === 0 })).some(e => e.type === 'dashHit'));
  assert.equal(blocked.hp, 40);
});

function combatInput(run, i) {
  const { hero } = run;
  const dangers = run.marks.filter(mark => mark.total - mark.t <= 31 && touches(mark, hero, .5));
  if (dangers.length) {
    const mark = dangers[0];
    const { fx, fz } = facingToward(mark, hero);
    const movement = mark.kind === 'line' ? { x: mark.fz, z: -mark.fx } : { x: fx, z: fz };
    return { ...movement, dash: i % 2 === 0 && !hero.dashCooldown && mark.total - mark.t < 24 };
  }
  const enemy = run.enemies.filter(e => !['dead', 'spawn', 'wake'].includes(e.state))
    .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
  if (!enemy) return {};
  return { ...towards(hero, enemy), strike: i % 6 === 0 && distance(hero, enemy) < 2.65 };
}

test('start to win through public inputs and choices, then a clean new run', () => {
  const run = runAt('grass', { seed: 19, firstVisit: true });
  const events = [];
  for (const [x, z] of [[-5, 71], [-4, 52], [-3, 35], [-2.6, 27]]) events.push(...walkTo(run, x, z));
  assert.equal(run.stepName, 'puzzle');
  events.push(...turn(run, 'A', 1), ...turn(run, 'B', 2));
  walkTo(run, 0, 8);
  events.push(...until(run, () => run.status === 'choosing', () => towards(run.hero, { x: 0, z: -4.6 })));
  assert.deepEqual(run.offer, deal(19, []));
  events.push(...choose(run, 0));
  for (const [x, z] of [[1.3, -3.3], [1.3, -7.8]]) walkTo(run, x, z);
  events.push(...until(run, () => run.stepName === 'court', () => towards(run.hero, PLACES.court)));
  assert.equal(run.gates.court, 'shut');
  assert.equal(run.hero.hearts, run.hero.maxHearts);
  assert.deepEqual(run.enemies.map(e => e.type), ['blob', 'blob', 'blob', 'raider']);
  assert.ok(run.enemies.every(e => e.state === 'spawn' && distance(run.hero, e) >= 4));
  events.push(...until(run, () => run.story.chests.big === 'shut' || run.status === 'choosing', i => combatInput(run, i), 7000));
  if (run.status !== 'choosing') events.push(...until(run, () => run.status === 'choosing', () => towards(run.hero, PLACES.bigChest)));
  assert.ok(!run.offer.includes(run.cards[0]));
  events.push(...choose(run, 0));
  assert.equal(run.story.chests.big, 'gone');
  events.push(...until(run, () => run.status === 'won', i => combatInput(run, i), 15000));
  assert.deepEqual(events.filter(e => e.type === 'step').map(e => e.name), ['puzzle', 'court', 'warden', 'end']);
  const waves = events.filter(e => e.type === 'wave');
  assert.deepEqual(waves.map(e => e.index), [1, 2]);
  assert.equal(waves[1].tick - events.find(e => e.type === 'waveClear').tick, 90);
  assert.equal(events.find(e => e.type === 'wake').tick - events.filter(e => e.type === 'chest').at(-1).tick, 60);
  assert.equal(run.tick - events.find(e => e.type === 'step' && e.name === 'end').tick, 60);
  assert.equal(run.gates.far, 'open');
  assert.equal(run.cards.length, 2);
  assert.equal(run.stats.deaths, 0);
  const clean = runAt('grass', { seed: 19, firstVisit: true });
  assert.deepEqual(clean.cards, []);
  assert.equal(clean.tick, 0);
  assert.equal(clean.story.solved, false);
  assert.deepEqual(clean.story.mirrors, { A: 6, B: 1 });
  assert.deepEqual(clean.gates, { front: 'shut', court: 'shut', far: 'shut' });
});
