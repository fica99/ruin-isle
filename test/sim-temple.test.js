import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, facingToward, touches } from '../src/enemies.js';
import { SPOTS, STAIRS, SEA, ground } from '../src/levels/temple/land.js';
import { checkpoint, createRun, step } from '../src/sim.js';
import { TUNING } from '../src/tuning.js';

const { lip, north } = STAIRS;
const newRun = step => createRun({ level: 'temple', step });
const has = (events, type) => events.some(e => e.type === type);
const liveMark = run => run.marks.find(mark => !mark.done);
const walk = (run, target, speed = .85) => {
  if (distance(run.hero, target) < .08) return {};
  const { fx, fz } = facingToward(run.hero, target);
  return { x: fx * speed, z: fz * speed };
};

function until(run, ready, input) {
  const events = [];
  for (let i = 0; !ready(events) && i < 8000; i++) events.push(...step(run, input(run)));
  assert.ok(ready(events), `${run.stepName}, tick ${run.tick}, hero at ${run.hero.x}, ${run.hero.z}`);
  return events;
}

test('the stairs crumble behind a runner, wait for one who stands, and never trap anyone', () => {
  for (const radius of [TUNING.hero.radius, TUNING.shade.radius]) {
    const joints = [[-10, 3.6], [-46, 3.6], [-56, 3.6], [-92, 3.6], [-97, 4.2],
      [-99.2, 4.2], [-108, 3.6], [-124, 3.6], [-127, 3.6]];
    for (const [z, width] of joints) for (const side of [-1, 0, 1]) {
      const point = { x: side * (width - radius - .001), z: z + .5 };
      ground.slide(point, 0, -1, radius);
      assert.equal(point.hit, false, `stair joint at ${z}, side ${side}`);
    }
    for (const side of [-1, 0, 1]) {
      const z = SPOTS.terraceStart.z + side * (3.2 - radius - .001);
      const terrace = { x: 8, z };
      ground.slide(terrace, 36, 0, radius, { court: 'open', smoke: 'open' });
      assert.equal(terrace.hit, false, `terrace side ${side}`);
      const threshold = { x: SPOTS.door.x + side * (2.5 - radius - .001), z: -148 };
      ground.slide(threshold, 0, -4, radius);
      assert.equal(threshold.hit, false, `threshold side ${side}`);
    }
  }

  const run = newRun('climb'), { hero, story } = run;
  const northward = r => {
    assert.ok(!ground.hole(hero.x, hero.z, r) || hero.air > 0);
    return { z: -1, jump: hero.z <= lip + .7 && hero.z >= lip };
  };
  for (const stop of [-65, -77, -91]) {
    const events = until(run, () => hero.z <= stop, northward);
    assert.ok(!has(events, 'fell'));
    for (let i = 0; i < 300; i++) step(run);
    const edge = story.crumble;
    for (let i = 0; i < 120; i++) assert.ok(!has(step(run), 'crumble'));
    assert.equal(story.crumble, edge);
    assert.ok(edge - hero.z >= 4);
    assert.ok(!ground.hole(hero.x, hero.z, run));
  }

  // Jump and dash carry farther down the stairs than up: whoever lands south of the gap gets back by falling.
  const south = newRun('climb');
  until(south, () => south.hero.z < -69, () => ({ z: -1 }));
  until(south, () => south.hero.z > STAIRS.south, r => ({ z: 1,
    jump: r.hero.z > r.story.crumble - .3, dash: r.hero.air > 20 }));
  until(south, () => !south.hero.air, () => ({}));
  assert.ok(south.hero.z > STAIRS.south);
  until(south, e => has(e, 'back'), () => ({ z: -1 }));
  assert.ok(south.hero.z < south.story.crumble && !ground.hole(south.hero.x, south.hero.z, south));

  // Wherever the edge is, a safe spot it took away moves to firm ground with room around it.
  for (let crumble = STAIRS.south - 1; crumble >= lip; crumble--) {
    const taken = newRun('climb');
    taken.story.crumble = crumble;
    // In the air, where nothing renews the spot.
    Object.assign(taken.hero, { z: -104, y: 28, air: 1, safe: { x: 0, z: crumble + .5 } });
    step(taken);
    const { z } = taken.hero.safe;
    assert.ok(z <= crumble - 1 && [-.79, 0, .79].every(d => !ground.hole(0, z + d, taken)), `edge ${crumble}: ${z}`);
  }

  const back = until(run, e => has(e, 'back'), () => ({ z: 1 }));
  assert.ok(has(back, 'fell'));
  assert.ok(hero.z < story.crumble && !ground.hole(hero.x, hero.z, run));
  const crossing = until(run, () => hero.z < -105, northward);
  assert.ok(has(crossing, 'jump') && !has(crossing, 'fell'));
  until(run, () => story.crumble === lip, () => ({}));
  const northBack = until(run, e => has(e, 'back'), () => ({ z: 1 }));
  assert.ok(has(northBack, 'fell'));
  assert.ok(hero.z <= north && hero.z >= north - 2);
  assert.ok(!ground.hole(hero.x, hero.z, run));
  assert.equal(story.lost.length, STAIRS.south - lip);
  assert.ok(story.lost.every((tick, index) => index === 0 || tick > story.lost[index - 1]));
});

function shadowInput(run, careful) {
  const mark = liveMark(run), move = run.enemies.find(e => e.type === 'shadow').move;
  if (!mark) return walk(run, { x: 51, z: -140 });
  if (!careful) return {};
  const left = mark.due - run.tick;
  if (move === 'slam' && left <= 19) return { x: mark.x > SPOTS.doorCourt.x ? -1 : 1, dash: true };
  if (move === 'sweep' && left === 15) return { jump: true };
  return {};
}

test('a dash avoids the slam, a jump the sweep, standing still neither, and nothing avoids the last blow', () => {
  for (const defense of ['still', 'dash', 'jump']) {
    const run = newRun('shadow'), { hero } = run;
    // Smoke shuts the way back to the terrace: the fight is fought here.
    assert.equal(run.gates.smoke, 'shut');
    until(run, () => run.tick === 120, r => walk(r, { x: 30, z: SPOTS.terraceStart.z }));
    assert.ok(hero.x > 40 && hero.x < 41);
    const events = until(run, () => run.stepName === 'fall', () => {
      const mark = liveMark(run), enemy = run.enemies[0];
      if (enemy.move === 'last' && mark) {
        assert.equal(run.pace, TUNING.shadow.last.pace);
        assert.deepEqual([mark.x, mark.z], [hero.x, hero.z]);
        const left = mark.due - run.tick;
        if (left === 1) hero.immune = TUNING.hero.immune;
        if (defense === 'dash' && left <= 5) return { x: 1, dash: true };
        if (defense === 'jump' && left === 15) return { jump: true };
      }
      return shadowInput(run, defense !== 'still');
    });
    const blows = events.filter(e => e.type === 'strike');
    const times = defense === 'still' ? 3 : 1;
    assert.deepEqual(blows.map(e => e.move), [...Array(times).fill('slam'), ...Array(times).fill('sweep'), 'last']);
    const hit = cast => events.some(e => e.type === 'hurt' && e.cast === cast);
    for (const strike of blows) assert.equal(hit(strike.cast), strike.move === 'last' || defense === 'still');
    assert.ok(defense !== 'dash' || events.filter(e => e.type === 'dash').length === 2);
    assert.ok(defense !== 'jump' || hero.air > 0);
    assert.deepEqual(run.story.from, { x: blows.at(-1).x, y: hero.y, z: blows.at(-1).z });
    assert.equal(hero.state, 'held');
    assert.equal(run.story.sword, 'broken');
    assert.equal(run.pace, 1);
  }
});

/** No two players are alike: the seed sets how fast this one walks, looks around, reacts and presses. */
function templeInput({ careful = true, seed = 11 } = {}) {
  const pace = .8 + (seed % 11) * .01, pause = 45 + seed * 2, react = 22 + seed % 7, rhythm = 5 + seed % 4;
  let look = 180, landings = 0, misses = 0, backtracking = false, walkedBack = false, observedWave = 0;
  return (run, last, i) => {
    const { hero, story } = run;
    if (run.stepName === 'climb') {
      if (look > 0) {
        look--;
        return {};
      }
      if (hero.z <= [-48, -92.5, -104][landings]) {
        landings++;
        look = pause;
        return {};
      }
      if (!careful && !walkedBack && (backtracking || hero.z < -75)) {
        backtracking = true;
        walkedBack = last.some(e => e.type === 'back');
        return { z: pace };
      }
      if (last.some(e => e.type === 'fell' && e.z < lip)) misses++;
      return { z: -pace, jump: (careful || misses >= 3) && hero.z <= lip + .3 + (seed % 5) * .15 && hero.z >= lip };
    }
    if (run.stepName === 'fight') {
      if (has(last, 'strike')) observedWave = story.wave;
      const mark = run.marks.find(m => !m.done && m.due - run.tick <= react && touches(m, hero, .5));
      if (mark && careful) {
        const { fx, fz } = facingToward(mark, hero);
        return { x: fx * pace, z: fz * pace, dash: i % 2 === 0 && !hero.dashCooldown };
      }
      const foe = run.enemies.filter(e => e.hp && e.state !== 'spawn')
        .sort((a, b) => distance(a, hero) - distance(b, hero))[0];
      if (!foe) return walk(run, SPOTS.fight);
      const gap = distance(foe, hero);
      // Watch the first blow of each wave before committing to a chain.
      if (careful && observedWave !== story.wave) return gap < 1.8 ? {} : walk(run, foe);
      if (!careful && run.stats.hitsTaken < 4) return gap < 1.4 ? {} : walk(run, foe);
      return { ...walk(run, foe), strike: i % rhythm === 0 && gap < 2.65 };
    }
    if (run.stepName === 'terrace') {
      if (hero.x < 8 && Math.abs(hero.z - SPOTS.terraceStart.z) > .12) {
        return walk(run, { x: 7, z: SPOTS.terraceStart.z });
      }
      return walk(run, { x: SPOTS.doorCourt.x, z: SPOTS.terraceStart.z });
    }
    if (run.stepName === 'shadow') return shadowInput(run, careful);
    return {};
  };
}

function play(run, options) {
  const input = templeInput(options), events = [], elapsed = {};
  let last = [];
  for (let i = 0; run.status !== 'won' && i < 12000; i++) {
    const name = run.stepName;
    elapsed[name] = (elapsed[name] ?? 0) + 1 / (60 * run.pace);
    last = step(run, input(run, last, i));
    events.push(...last);
    assert.ok(run.status === 'play' || run.status === 'won');
    if (name === 'fall') {
      const { hero } = run;
      assert.equal(hero.state, 'held');
      assert.equal(hero.vx, (hero.x - hero.px) * 60);
      assert.equal(hero.vz, (hero.z - hero.pz) * 60);
      assert.equal(hero.vy, (hero.y - hero.py) * 60);
      if (ground.walk(hero.x, hero.z) < 0) assert.ok(hero.y >= ground.height(hero.x, hero.z) - 1e-8);
      if (has(last, 'sea')) assert.equal(hero.y, SEA);
    }
  }
  assert.equal(run.status, 'won', `${run.stepName} ${run.tick} ${JSON.stringify(elapsed)} at ${run.hero.x}, ${run.hero.z}`);
  return { events, elapsed };
}

test('a careful player and a clumsy one both reach the sea, beat by beat', () => {
  // The court's gate blocks the way to the terrace until it has sunk.
  const cleared = newRun('fight');
  cleared.enemies = [];
  cleared.story.wave = 2;
  const sinking = until(cleared, () => cleared.gates.court === 'opening', () => ({}));
  assert.ok(!has(sinking, 'gate'));
  Object.assign(cleared.hero, { x: 7, z: SPOTS.fight.z, px: 7, pz: SPOTS.fight.z });
  for (let i = 1; i < TUNING.temple.fight.sink; i++) {
    step(cleared, { x: 1 });
    assert.ok(cleared.hero.x < 9.2 - TUNING.hero.radius + 1e-6 && cleared.stepName === 'fight');
  }
  assert.ok(has(step(cleared, { x: 1 }), 'gate') && cleared.stepName === 'terrace');
  const windows = { climb: [25, 50], fight: [12, 50], terrace: [12, 25], shadow: [12, 35], fall: [10, 10] };
  const storyEvents = ['door', 'rise', 'broken', 'dark', 'dark', 'dark', 'dark', 'sea', 'won'];
  for (const careful of [true, false]) for (let seed = 1; seed <= (careful ? 20 : 1); seed++) {
    const run = createRun({ level: 'temple', seed });
    const { events, elapsed } = play(run, { careful, seed });
    assert.deepEqual(events.filter(e => e.type === 'step').map(e => e.name), Object.keys(windows).slice(1));
    assert.deepEqual(events.map(e => e.type).filter(type => storyEvents.includes(type)), storyEvents);
    assert.deepEqual(events.filter(e => e.type === 'gate').map(e => [e.name, e.open]), [['court', true], ['smoke', false]]);
    const outs = events.filter(e => e.type === 'out');
    assert.deepEqual(outs.map(e => e.index), [0, 1, 2, 3]);
    assert.ok(events.indexOf(outs[3]) < events.findIndex(e => e.type === 'rise'));
    assert.deepEqual(events.filter(e => e.type === 'dark').map(e => e.index), [0, 1, 2, 3]);
    assert.equal(run.hero.hearts, TUNING.hero.hearts);
    if (careful) {
      const total = Object.values(elapsed).reduce((a, b) => a + b);
      assert.ok(total >= 80 && total <= 150, `seed ${seed}: ${total}s ${JSON.stringify(elapsed)}`);
      for (const [name, [min, max]] of Object.entries(windows)) {
        assert.ok(elapsed[name] >= min - 1e-8 && elapsed[name] <= max + 1e-8, `${name}: ${elapsed[name]}s`);
      }
    } else {
      const falls = events.filter(e => e.type === 'fell');
      assert.equal(falls.filter(e => e.z < lip).length, 3);
      assert.equal(falls.filter(e => e.z > lip).length, 1);
      assert.ok(events.filter(e => e.type === 'hurt' && e.by === 'shade').length >= 4);
      const blows = events.filter(e => e.type === 'strike' && e.enemyType === 'shadow');
      assert.deepEqual(blows.map(e => e.move), ['slam', 'slam', 'slam', 'sweep', 'sweep', 'sweep', 'last']);
      assert.ok(blows.every(blow => events.some(e => e.type === 'hurt' && e.cast === blow.cast)));
    }
  }
});

test('each temple step survives JSON and a checkpoint', () => {
  const middle = { climb: 1000, fight: 400, terrace: 280, shadow: 400, fall: 300 };
  for (const [name, ticks] of Object.entries(middle)) {
    const run = newRun(name), input = templeInput();
    let last = [];
    for (let i = 0; i < ticks; i++) last = step(run, input(run, last, i));
    assert.equal(run.stepName, name);
    const copy = JSON.parse(JSON.stringify(run));
    const saved = createRun({ checkpoint: checkpoint(run) });
    assert.equal(saved.stepName, name);
    for (let i = ticks; i < ticks + 400; i++) {
      const order = input(run, last, i);
      last = step(run, order);
      assert.deepEqual(last, step(copy, order));
      assert.deepEqual(copy, run);
    }
    play(saved);
  }
});
