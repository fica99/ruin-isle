import assert from 'node:assert/strict';
import test from 'node:test';
import { addEnemy } from '../src/enemies.js';
import { BOTS, newMemory } from '../src/lab/bots.js';
import { createLab } from '../src/lab/control.js';
import { REACTION } from '../src/lab/dodge.js';
import { FIGHTS } from '../src/lab/fights.js';
import { createInspector } from '../src/lab/inspect.js';
import { createRecorder, replay } from '../src/lab/record.js';
import { offer } from '../src/script.js';
import { choose, createRun, dropPresses, step } from '../src/sim.js';

const json = value => JSON.parse(JSON.stringify(value));

test('the inspector catches six planted faults', () => {
  const cases = {
    warning(run, events) {
      events.push({ type: 'strike', id: run.enemies[0].id, cast: 12345 });
      return true;
    },
    mark(run, events) {
      if (!run.marks.length || events.some(e => e.type === 'tell')) return false;
      run.marks[0].x += .1;
      return true;
    },
    turns(run) {
      if (run.enemies.filter(e => e.impact !== null).length !== 2) return false;
      const e = run.enemies.find(e => e.impact === null);
      e.impact = run.tick + 60;
      return true;
    },
    busy(run) {
      run.enemies[0].x = -6;
      return run.tick >= 362;
    },
    place(run) {
      Object.assign(run.hero, { x: 8, z: 20 });
      return true;
    },
    states(run) {
      run.enemies[0].state = 'dizzy';
      return true;
    }
  };
  for (const [rule, plant] of Object.entries(cases)) {
    const fixture = rule === 'busy' ? 'shade-cut' : 'blob-hop';
    const clean = FIGHTS[fixture].setup({ seed: 1 });
    if (rule === 'turns') {
      addEnemy(clean, 'blob', { x: 1.4, z: clean.hero.z }, 'move', []);
      addEnemy(clean, 'blob', { x: 0, z: clean.hero.z + 9 }, 'move', []);
    }
    if (rule === 'busy') {
      clean.enemies = [];
      addEnemy(clean, 'shade', { x: -6, z: clean.hero.z }, 'move', []);
    }
    const broken = json(clean);
    const good = createInspector(clean), bad = createInspector(broken);
    let planted = false;
    for (let i = 0; i < 400 && !planted; i++) {
      good.look(step(clean));
      const events = step(broken);
      planted = plant(broken, events);
      bad.look(events);
    }
    assert.ok(planted, `never planted ${rule}`);
    assert.deepEqual(good.faults, [], `clean ${rule} fixture`);
    assert.deepEqual(bad.faults.map(fault => fault.rule), [rule], JSON.stringify(bad.faults));
  }
});

test('the escape rule sees height and dash immunity', () => {
  for (const ready of [false, true]) {
    const run = json(FIGHTS.shadow.setup({ seed: 1 }));
    const inspector = createInspector(run), enemy = run.enemies[0];
    assert.ok(run.hero.y > run.tuning.jump.low);
    run.hero.dashCooldown = ready ? 0 : REACTION + 1;
    run.tuning.shadow.sweep.tell = REACTION;
    // The mark covers every route on the first reaction tick, before a jump clears it.
    Object.assign(enemy, { state: 'tell', move: 'sweep' });
    run.tick++;
    const mark = { id: run.nextId++, cast: enemy.id, enemyId: enemy.id, kind: 'circle',
      x: run.hero.x, z: run.hero.z, r: 8, low: true, total: REACTION, due: run.tick + REACTION };
    run.marks.push(mark);
    inspector.look([{ type: 'tell', id: enemy.id, enemyType: 'shadow', move: 'sweep', cast: mark.cast }]);
    assert.deepEqual(inspector.faults.map(fault => fault.rule), ready ? [] : ['escape']);
  }
});

test('a recording replays tick for tick', t => {
  globalThis.window = {};
  t.after(() => { delete globalThis.window; });
  for (const level of ['meadow', 'temple']) {
    const run = createRun({ level, seed: 3 });
    // The temple has no chest, so start its recording with a real offer already open.
    if (level === 'temple') offer(run, []);
    const full = createRecorder(run), rolling = createRecorder(run, { rolling: true });
    const game = { run }, lab = createLab(game);
    const events = [], memory = newMemory(run.seed);
    let calls = 0, seconds = 0, froze = false;
    while (calls < 7800) {
      const order = BOTS.walker(run, memory);
      lab.stepping(run);
      if (run.status === 'choosing') {
        const picked = choose(run, order.choose);
        events.push(...picked);
        full.choose(run, order.choose, picked);
        rolling.choose(run, order.choose, picked);
        lab.chose(run, order.choose, picked);
      } else {
        const before = run.tick, pace = run.pace;
        const after = step(run, order);
        if (run.tick > before) seconds += 1 / (60 * pace);
        froze ||= run.tick === before && run.status === 'play';
        events.push(...after);
        full.order(run, order, after);
        rolling.order(run, order, after);
        lab.stepped(run, order, after);
        calls++;
      }
    }
    assert.equal(run.status, 'won');
    assert.ok(froze && events.some(e => e.type === 'card'));
    const saved = json(full.take()), tail = json(rolling.take());
    assert.deepEqual(json(window.__lab.recording()), tail);
    assert.equal(saved.engine, 'node');
    assert.ok(Math.abs(saved.seconds - seconds) < 1e-8);
    assert.equal(saved.calls, calls);
    // The rolling one keeps 60 to 90 s: all of a short run, the last part of a long one (the temple takes about 100 s).
    const trimmed = tail.calls < calls && tail.seconds >= 60 && tail.seconds <= 90 + 1e-8;
    if (seconds < 60) assert.equal(tail.calls, calls);
    else if (seconds > 90) assert.ok(trimmed, `${tail.seconds}`);
    else assert.ok(tail.calls === calls || trimmed, `${tail.seconds}`);
    const played = replay(saved, { inspect: true });
    assert.ok(played.same);
    assert.deepEqual(played.faults, []);
    assert.deepEqual(played.run, run);
    assert.deepEqual(played.events, events);
    const recent = replay(tail, { inspect: true });
    assert.ok(recent.same);
    assert.deepEqual(recent.faults, []);
    assert.deepEqual(recent.run, run);
    assert.deepEqual(recent.events, events.slice(events.length - recent.events.length));
    saved.orders = saved.orders.replace(/(^| )(\d+\*)?[^# ,]+,/, '$1$2-0.625,');
    const changed = replay(saved);
    assert.equal(changed.same, false);
    assert.deepEqual(changed.firstDifference, [0, 60]);
    assert.throws(() => replay({ ...saved, v: 1 }), /version/);
    assert.throws(() => replay({ ...saved, orders: 'no movement' }), /Malformed/);
    game.run = createRun({ level, seed: 4 });
    lab.stepping(game.run);
    lab.stepped(game.run, {}, step(game.run));
    lab.stepping(game.run);
    lab.stepped(game.run, {}, step(game.run));
    const restarted = window.__lab.recording();
    assert.equal(restarted.seed, 4);
    assert.equal(restarted.calls, 2);
    assert.equal(replay(restarted).same, true);
    for (const order of [{ strike: true }, {}, { strike: true }]) {
      lab.stepping(game.run);
      lab.stepped(game.run, order, step(game.run, order));
    }
    assert.equal(game.run.buffer.strike, true);
    dropPresses(game.run);
    lab.stepping(game.run);
    lab.stepped(game.run, {}, step(game.run));
    assert.equal(replay(window.__lab.recording()).same, true);
  }

  const chest = createRun({ level: 'meadow', seed: 7 }), memory = newMemory(7);
  const lab = createLab({ run: chest });
  function chestStep(order) {
    lab.stepping(chest);
    lab.stepped(chest, order, step(chest, order));
  }
  let jumped = false, struck = false, pending = false;
  for (let i = 0; i < 3000 && chest.status === 'play'; i++) {
    const order = BOTS.walker(chest, memory);
    if (!jumped && chest.stepName === 'puzzle' && chest.gates.front === 'open' && chest.hero.z < -1) {
      order.jump = jumped = true;
    } else if (jumped && !struck && chest.hero.air) order.strike = struck = true;
    pending = chest.buffer.strike;
    chestStep(order);
  }
  assert.ok(pending && chest.story.chests.small === 'open' && chest.status === 'choosing');
  assert.equal(chest.buffer.strike, false);
  lab.stepping(chest);
  lab.chose(chest, 0, choose(chest, 0));
  chestStep({ strike: true });
  assert.ok(chest.buffer.strike);
  dropPresses(chest);
  chestStep({});
  const saved = window.__lab.recording();
  assert.equal(saved.orders.split(' ').filter(token => token === '!').length, 1);
  assert.equal(replay(saved, { inspect: true }).same, true);

  const court = createRun({ level: 'meadow', step: 'court', seed: 7 });
  while (!court.marks.length && court.tick < 300) step(court);
  assert.ok(court.marks.length);
  const full = createRecorder(court), rolling = createRecorder(court, { rolling: true });
  for (let i = 0; i < 6500; i++) {
    const events = step(court);
    full.order(court, {}, events);
    rolling.order(court, {}, events);
  }
  assert.ok(court.stats.deaths);
  const tail = rolling.take();
  assert.ok(tail.calls < full.take().calls && tail.seconds >= 60 && tail.seconds < 90);
  for (const saved of [full.take(), tail]) {
    const restored = replay(saved, { inspect: true });
    assert.ok(restored.same);
    assert.deepEqual(restored.faults, []);
  }
});

test('the lab stays out of the player\'s bundle', async () => {
  const { build } = await import('esbuild');
  for (const lab of [false, true]) {
    const { metafile, outputFiles } = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', write: false,
      metafile: true, define: { LAB: String(lab) }, logLevel: 'silent' });
    assert.deepEqual(Object.keys(metafile.inputs).filter(file => file.includes('src/lab/')), []);
    const code = outputFiles[0].text;
    assert.ok(code.includes('./speed.js'));
    // Only a build made for the lab knows the controls' file at all.
    assert.equal(code.includes('./control.js'), lab);
  }
});

test('the order language of play.py parses and times right', async () => {
  const { plan } = await import('../src/lab/orders.js');
  assert.deepEqual(plan('forward 1.2, jump, left+strike 0.3, wait 0.5, turn right 45, forward+right'), [
    { ticks: 72, hold: ['forward'], tap: [], turn: 0 },
    { ticks: 6, hold: [], tap: ['jump'], turn: 0 },
    { ticks: 18, hold: ['left'], tap: ['strike'], turn: 0 },
    { ticks: 30, hold: [], tap: [], turn: 0 },
    { ticks: Math.round(Math.PI / 4 / 2.3 * 60), hold: [], tap: [], turn: Math.PI / 4 },
    { ticks: 18, hold: ['forward', 'right'], tap: [], turn: 0 }
  ]);
  for (const bad of ['fly 1', 'forward -1', 'forward 1 2', 'turn up 30', 'wait+jump', 'forward+back+left', 'wait 61', Array(101).fill('jump').join(',')]) {
    assert.throws(() => plan(bad), Error, bad.slice(0, 20));
  }
  assert.throws(() => plan('fly'), /Known orders: forward/);
});
