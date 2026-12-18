import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseTier, pictureTiers, startTier } from '../src/view/tiers.js';

test('the memory cap keeps a tier out of the choice, a forced quality wins, and nothing fitting leaves tier 0', async () => {
  const rows = pictureTiers(1440, 900, 2, false), cheap = async () => 1;          // a card fast enough for any tier
  const upTo = top => row => row.index <= top;
  assert.equal((await chooseTier(rows, 'auto', 1000 / 60, cheap)).index, 3);
  assert.equal(startTier(rows, upTo(1)), 1);
  assert.equal((await chooseTier(rows, 'auto', 1000 / 60, cheap, 1)).index, 1);
  assert.equal(startTier(rows, upTo(1), 3), 3);
  assert.equal(startTier(rows, () => false), 0);
  assert.equal((await chooseTier(rows, 'auto', 1000 / 60, cheap, 0)).index, 0);
});
