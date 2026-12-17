import assert from 'node:assert/strict';
import test from 'node:test';
import { FIGHTS, playFight, playLevel } from '../src/lab/fights.js';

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
      if (bot === 'careful' && (!result.won || (fight.temple || fight.shadow || name.startsWith('shade')) && result.taken > 2) ||
        bot === 'idle' && (!result.shadowBlows || result.shadowMisses)) limits.push({ name, bot, seed, tick: result.tick });
    }
    for (const move of fight.seen ?? []) if (!seen.has(move)) missing.push({ name, move });
  }
  for (const level of ['meadow', 'temple']) for (const seed of [1, 2, 3]) {
    const result = playLevel(level, 'walker', seed);
    if (!result.won || level === 'temple' && result.taken > 2) limits.push({ level, seed, tick: result.tick });
    for (const fault of result.faults) faults.push({ level, bot: 'walker', seed, ...fault });
  }
  assert.deepEqual({ faults, limits, missing }, { faults: [], limits: [], missing: [] });
});
