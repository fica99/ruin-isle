import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { choose, createRun, step } from '../src/sim.js';
import { TUNING } from '../src/tuning.js';

// Three runs of the meadow, recorded before the rules were split into levels: one clean win, two with careless starts.
const recorded = JSON.parse(readFileSync(new URL('./meadow-replay.json', import.meta.url), 'utf8'));
const HERO = ['x', 'z', 'fx', 'fz', 'px', 'pz', 'vx', 'vz', 'hearts', 'maxHearts', 'immune', 'state', 'stateTick', 'strikeIndex', 'strikePhase', 'dashCooldown', 'ramp', 'touched', 'windSent', 'dashSafe'];
const STORY = ['mirrors', 'mirrorTick', 'beam', 'solved', 'chests', 'chestTick', 'wave', 'stageAt'];
const RUN = ['tick', 'status', 'stepName', 'stepTick', 'nextId', 'gates', 'gateTick', 'cards', 'offer', 'lastHit', 'stats', 'downTick', 'freeze', 'lastImpact', 'projectiles', 'solids', 'enemies', 'marks'];
const NEW = new Set(['jump', 'land', 'checkpoint']);
const pick = (from, keys) => Object.fromEntries(keys.map(key => [key, from[key]]));

/** State and events in the shape they had then. */
function normal(run, events) {
  const state = pick(run, RUN);
  state.enemies = run.enemies.map(({ leashed, cast, ...enemy }) => enemy);
  state.marks = run.marks.map(({ cast, ...mark }) => mark);
  return [state, pick(run.hero, HERO), pick(run.story ?? run, STORY), events.filter(e => !NEW.has(e.type)).map(({ cast, ...e }) => {
    if (e.type === 'tell') { delete e.x; delete e.z; }
    return e;
  })];
}

test('the meadow plays the recorded runs tick by tick as before the split', () => {
  for (const { seed, step: stepName, firstVisit, steps, end, inputs, marks } of recorded) {
    const run = createRun({ seed, step: stepName, firstVisit, tuning: TUNING }), want = marks.split(' ');
    let hash = '', n = 0;
    for (const part of inputs.split(' ')) {
      const [, count = 1, order] = part.match(/^(?:(\d+)\*)?(.*)$/);
      for (let i = 0; i < Number(count); i++) {
        const [x, z, press = ''] = order.split(',');
        const events = order[0] === '#' ? choose(run, Number(order.slice(1)))
          : step(run, { x: Number(x), z: Number(z), strike: press.includes('s'), dash: press.includes('d') });
        hash = createHash('sha1').update(hash + JSON.stringify(normal(run, events))).digest('hex').slice(0, 10);
        if (++n % 50 === 0) assert.equal(hash, want[n / 50 - 1], `seed ${seed}: the run differs between steps ${n - 50} and ${n}`);
      }
    }
    assert.equal(n, steps);
    assert.equal(hash, want.at(-1));
    assert.deepEqual({ status: run.status, step: run.stepName, deaths: run.stats.deaths, tick: run.tick }, end);
  }
});
