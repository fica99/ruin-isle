import assert from 'node:assert/strict';
import test from 'node:test';
import { FIGHTS, limitsOf, playFight, playLevel } from '../src/lab/fights.js';
import { BOTS, newMemory } from '../src/lab/bots.js';
import { courtDone } from '../src/lab/speed.js';
import { choose, createRun, step } from '../src/sim.js';

test('the small fight set sees every move and holds the limits', () => {
  const faults = [], limits = [], missing = [];
  for (const [name, fight] of Object.entries(FIGHTS)) {
    const seen = new Set();
    const bots = ['careful', 'masher', 'clumsy'];
    if (fight.shadow) bots.push('idle');
    for (const seed of [1, 2, 3]) for (const bot of bots) {
      const result = playFight(name, bot, seed);
      for (const move of Object.keys(result.seen)) seen.add(move);
      for (const fault of result.faults) faults.push({ name, bot, seed, ...fault });
      limits.push(...limitsOf(name, bot, seed, result));
    }
    for (const move of fight.seen ?? []) if (!seen.has(move)) missing.push({ name, move });
  }
  for (const level of ['meadow', 'temple']) for (const seed of [1, 2, 3]) {
    const result = playLevel(level, 'walker', seed);
    limits.push(...limitsOf(level, 'walker', seed, result));
    for (const fault of result.faults) faults.push({ level, bot: 'walker', seed, ...fault });
  }
  assert.deepEqual({ faults, limits, missing }, { faults: [], limits: [], missing: [] });

  // The speed page plays each court until its last wave is down, not to the quiet gap between waves.
  for (const [level, stepName] of [['meadow', 'court'], ['temple', 'fight']]) {
    const part = { level, step: stepName, untilClear: true }, run = createRun({ level, step: stepName, seed: 7 });
    const memory = newMemory(7);
    let gap = false, done = false;
    for (let i = 0; i < 60 * 60 && !done; i++) {
      const order = BOTS.walker(run, memory);
      if (run.status === 'choosing') choose(run, order.choose);
      else step(run, order);
      if (run.stepName === stepName && run.enemies.every(e => !e.hp)) gap ||= !courtDone(part, run);
      done = courtDone(part, run);
    }
    assert.ok(gap && done, `${level}: gap ${gap}, done ${done}`);
  }
});
